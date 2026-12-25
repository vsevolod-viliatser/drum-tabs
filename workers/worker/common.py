"""Shared worker loop: command in -> event out, with retries and DLQ.

Topology is owned by the api; workers only wait for their queue to exist.
Handlers return a result dict, or {"error": ...} for a permanent failure;
an exception is a transient failure unless is_permanent() says otherwise.
"""

import json
import logging
import os
import threading
import time
from typing import Callable

import pika
from minio import Minio
from minio.error import S3Error

EXCHANGE = "jobs"
RETRY_DELAYS = ["5s", "30s"]  # exchange jobs.retry.<delay>, index = attempt - 1
MAX_ATTEMPTS = 3
BUCKET = os.environ.get("S3_BUCKET", "drumtabs")

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
logging.getLogger("pika").setLevel(logging.WARNING)
log = logging.getLogger("worker")

Handler = Callable[[dict, Minio], dict]

PERMANENT_MARKERS = (
    "private video",
    "unavailable",  # "This video is unavailable", "Video unavailable"
    "not available",
    "sign in to confirm your age",
    "is not a valid url",
    "unsupported url",
)


def is_permanent(exc: Exception) -> bool:
    return any(m in str(exc).lower() for m in PERMANENT_MARKERS)


def storage() -> Minio:
    return Minio(
        os.environ.get("S3_ENDPOINT", "s3:9000"),
        access_key=os.environ["S3_ACCESS_KEY"],
        secret_key=os.environ["S3_SECRET_KEY"],
        secure=False,
    )


def object_exists(s3: Minio, key: str) -> bool:
    try:
        s3.stat_object(BUCKET, key)
        return True
    except S3Error as e:
        if e.code in ("NoSuchKey", "NoSuchObject"):
            return False
        raise


def job_log(job_id: str, msg: str, *args) -> None:
    log.info("jobId=%s " + msg, job_id, *args)


def run(queue: str, stage: str, handler: Handler) -> None:
    s3 = storage()
    while True:
        try:
            _consume(queue, stage, handler, s3)
        except pika.exceptions.AMQPError as e:
            log.warning("amqp connection lost (%r), reconnecting in 3s", e)
            time.sleep(3)


def _wait_for_queue(params: pika.URLParameters, queue: str) -> None:
    """Probe on a throwaway connection: a failed passive declare closes the channel,
    and reusing that connection for consuming left a zombie consumer behind."""
    while True:
        conn = pika.BlockingConnection(params)
        try:
            conn.channel().queue_declare(queue, passive=True)
            return
        except pika.exceptions.ChannelClosedByBroker:
            log.info("queue %s not declared yet (api owns topology), waiting", queue)
            time.sleep(2)
        finally:
            if conn.is_open:
                conn.close()


def _run_in_thread(conn: pika.BlockingConnection, fn: Callable[[], dict]):
    """Run a long CPU job off the I/O thread so pika keeps answering heartbeats."""
    box: dict = {}

    def target():
        try:
            box["result"] = fn()
        # BaseException: a library calling sys.exit() (SystemExit) must fail the job, not kill the
        # thread silently -> crash the process -> redeliver the same message forever
        except BaseException as e:  # noqa: BLE001 - classified by caller
            box["exc"] = e

    t = threading.Thread(target=target, daemon=True)
    t.start()
    try:
        while t.is_alive():
            conn.process_data_events(time_limit=1)
    except pika.exceptions.AMQPError:
        t.join()  # the broker sends this message again after the reconnect: don't work on it twice at once
        raise
    return box.get("result"), box.get("exc")


def _publish(ch, exchange: str, routing_key: str, body: dict, headers: dict | None = None) -> None:
    ch.basic_publish(
        exchange,
        routing_key,
        json.dumps(body).encode(),
        pika.BasicProperties(content_type="application/json", delivery_mode=2, headers=headers),
        mandatory=True,
    )


def _consume(queue: str, stage: str, handler: Handler, s3: Minio) -> None:
    params = pika.URLParameters(os.environ["AMQP_URL"])
    _wait_for_queue(params, queue)
    conn = pika.BlockingConnection(params)
    try:
        _consume_on(conn, queue, stage, handler, s3)
    finally:
        # never leave a half-dead connection behind: its consumer would keep holding an unacked message
        if conn.is_open:
            conn.close()


def _consume_on(conn: pika.BlockingConnection, queue: str, stage: str, handler: Handler, s3: Minio) -> None:
    ch = conn.channel()
    ch.confirm_delivery()  # publish raises if the broker can't route/persist it
    ch.basic_qos(prefetch_count=1)
    log.info("consuming %s", queue)

    for method, props, body in ch.consume(queue):
        msg = json.loads(body)
        job_id = msg.get("jobId", "?")
        attempt = int((props.headers or {}).get("x-attempt", 1))
        job_log(job_id, "%s start attempt=%d redelivered=%s", stage, attempt, method.redelivered)
        started = time.perf_counter()
        result, exc = _run_in_thread(conn, lambda: handler(msg, s3))
        took = time.perf_counter() - started

        if exc is None and "error" not in result:
            _publish(ch, EXCHANGE, f"{stage}.completed", {"jobId": job_id, **result})
            ch.basic_ack(method.delivery_tag)
            job_log(job_id, "%s completed in %.1fs", stage, took)
            continue

        error = result["error"] if exc is None else f"{type(exc).__name__}: {exc}"
        permanent = exc is None or is_permanent(exc)
        if not permanent and attempt < MAX_ATTEMPTS:
            delay = RETRY_DELAYS[attempt - 1]
            _publish(ch, f"jobs.retry.{delay}", method.routing_key, msg, {"x-attempt": attempt + 1})
            ch.basic_ack(method.delivery_tag)
            job_log(job_id, "%s failed (%s), retry in %s", stage, error, delay)
            continue

        _publish(ch, EXCHANGE, f"{stage}.failed", {"jobId": job_id, "stage": stage, "error": error[:500]})
        ch.basic_nack(method.delivery_tag, requeue=False)  # -> <queue>.dlq
        job_log(job_id, "%s failed permanently after attempt %d: %s", stage, attempt, error)
