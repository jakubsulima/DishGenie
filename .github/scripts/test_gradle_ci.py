import io
import unittest
from contextlib import redirect_stdout
from unittest.mock import Mock

from gradle_ci import MAVEN_RATE_LIMIT, run_with_retry

GRADLE_COMMAND = ["./gradlew", "test", "--tests", "*IT"]
RATE_LIMIT_LOG = (
    "> Could not GET 'https://repo.maven.apache.org/maven2/org/springframework/boot/"
    "spring-boot-starter-test/4.1.2/spring-boot-starter-test-4.1.2.pom'. "
    "Received status code 429 from server: Too Many Requests"
)


class GradleCiTest(unittest.TestCase):
    def setUp(self):
        # Simulated Maven errors must not create real Actions warning annotations.
        redirect = redirect_stdout(io.StringIO())
        redirect.__enter__()
        self.addCleanup(redirect.__exit__, None, None, None)

    def test_detects_the_reported_dependency_download_error(self):
        self.assertIsNotNone(MAVEN_RATE_LIMIT.search(RATE_LIMIT_LOG))

    def test_application_429_and_missing_artifacts_do_not_qualify(self):
        for log in (
            "Expected HTTP 200 but got 429",
            "Could not GET 'https://example.com/api'. Received status code 429",
            RATE_LIMIT_LOG.replace("status code 429", "status code 404"),
        ):
            with self.subTest(log=log):
                self.assertIsNone(MAVEN_RATE_LIMIT.search(log))

    def test_success_is_not_repeated(self):
        execute, sleep = Mock(return_value=(0, False)), Mock()
        self.assertEqual(run_with_retry(GRADLE_COMMAND, execute, sleep), 0)
        execute.assert_called_once_with(GRADLE_COMMAND)
        sleep.assert_not_called()

    def test_test_failure_is_not_repeated_or_hidden(self):
        execute, sleep = Mock(return_value=(1, False)), Mock()
        self.assertEqual(run_with_retry(GRADLE_COMMAND, execute, sleep), 1)
        execute.assert_called_once_with(GRADLE_COMMAND)
        sleep.assert_not_called()

    def test_download_rate_limit_gets_one_delayed_retry(self):
        execute, sleep = Mock(side_effect=[(1, True), (0, False)]), Mock()
        self.assertEqual(run_with_retry(GRADLE_COMMAND, execute, sleep), 0)
        self.assertEqual(execute.call_count, 2)
        self.assertEqual(execute.call_args_list[0], execute.call_args_list[1])
        sleep.assert_called_once_with(60)

    def test_persistent_rate_limit_still_fails_after_one_retry(self):
        execute, sleep = Mock(return_value=(1, True)), Mock()
        self.assertEqual(run_with_retry(GRADLE_COMMAND, execute, sleep), 1)
        self.assertEqual(execute.call_count, 2)
        sleep.assert_called_once_with(60)

    def test_a_real_test_failure_after_download_retry_still_fails(self):
        execute, sleep = Mock(side_effect=[(1, True), (2, False)]), Mock()
        self.assertEqual(run_with_retry(GRADLE_COMMAND, execute, sleep), 2)
        self.assertEqual(execute.call_count, 2)


if __name__ == "__main__":
    unittest.main()
