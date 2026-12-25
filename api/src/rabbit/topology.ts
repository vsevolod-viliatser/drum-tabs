import type { ConfirmChannel } from 'amqplib';

/** The api owns the broker topology; workers only wait for their queue to exist. */
export const EXCHANGE = 'jobs';
export const DEAD_EXCHANGE = 'jobs.dead';
export const EVENTS_QUEUE = 'api.events';
const WORKER_QUEUES = { downloader: 'download.requested', separator: 'separate.requested', transcriber: 'transcribe.requested' };
const RETRY_DELAYS_MS = { '5s': 5_000, '30s': 30_000, '120s': 120_000 }; // must match workers/worker/common.py

export async function assertTopology(ch: ConfirmChannel): Promise<void> {
  await ch.assertExchange(EXCHANGE, 'topic', { durable: true });
  await ch.assertExchange(DEAD_EXCHANGE, 'direct', { durable: true });

  const bindings: [string, string[]][] = [
    ...Object.entries(WORKER_QUEUES).map(([q, key]): [string, string[]] => [q, [key]]),
    [EVENTS_QUEUE, ['*.completed', '*.failed']],
  ];
  for (const [queue, keys] of bindings) {
    // nack(requeue=false) dead-letters to <queue>.dlq for inspection
    await ch.assertQueue(queue, { durable: true, deadLetterExchange: DEAD_EXCHANGE, deadLetterRoutingKey: queue });
    await ch.assertQueue(`${queue}.dlq`, { durable: true });
    await ch.bindQueue(`${queue}.dlq`, DEAD_EXCHANGE, queue);
    for (const key of keys) await ch.bindQueue(queue, EXCHANGE, key);
  }

  // delayed retry: a fanout exchange per delay -> queue with TTL -> dead-letters back to `jobs`
  // keeping the original routing key. One queue per delay avoids per-message-TTL head-of-line blocking.
  for (const [name, ttl] of Object.entries(RETRY_DELAYS_MS)) {
    const retry = `jobs.retry.${name}`;
    await ch.assertExchange(retry, 'fanout', { durable: true });
    await ch.assertQueue(retry, { durable: true, messageTtl: ttl, deadLetterExchange: EXCHANGE });
    await ch.bindQueue(retry, retry, '');
  }
}
