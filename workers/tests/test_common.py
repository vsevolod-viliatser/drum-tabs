import threading
import unittest

import pika

from worker.common import _run_in_thread


class LostConnection:
    def process_data_events(self, time_limit):
        raise pika.exceptions.ConnectionClosedByBroker(320, "restart")


class RunInThread(unittest.TestCase):
    def test_a_lost_connection_waits_for_the_running_job(self):
        release, finished = threading.Event(), threading.Event()

        def job():
            release.wait(5)
            finished.set()
            return {}

        threading.Timer(0.1, release.set).start()
        with self.assertRaises(pika.exceptions.AMQPError):
            _run_in_thread(LostConnection(), job)
        self.assertTrue(finished.is_set())
