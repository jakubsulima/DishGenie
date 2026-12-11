import unittest

from required_checks import ALWAYS_REQUIRED, AREA_JOBS, failures


def results(*changed):
    outputs = {area: str(area in changed).lower() for area in AREA_JOBS}
    jobs = set(ALWAYS_REQUIRED).union(*AREA_JOBS.values())
    needed = set(ALWAYS_REQUIRED).union(*(AREA_JOBS[area] for area in changed))
    needs = {job: {"result": "success" if job in needed else "skipped"} for job in jobs}
    needs["changes"]["outputs"] = outputs
    return needs


class RequiredChecksTest(unittest.TestCase):
    def test_documentation_change_can_skip_unaffected_jobs(self):
        self.assertEqual(failures(results()), [])

    def test_frontend_change_can_skip_backend_jobs(self):
        self.assertEqual(failures(results("frontend", "docker_frontend")), [])

    def test_all_changed_areas_pass(self):
        self.assertEqual(failures(results(*AREA_JOBS)), [])

    def test_failed_or_cancelled_job_blocks_merge(self):
        for job in ("frontend-e2e", "backend-unused-code", "docker-images"):
            for result in ("failure", "cancelled"):
                with self.subTest(job=job, result=result):
                    needs = results(*AREA_JOBS)
                    needs[job]["result"] = result
                    self.assertTrue(failures(needs))

    def test_unexpected_skip_of_needed_job_blocks_merge(self):
        needs = results("frontend")
        needs["frontend-e2e"]["result"] = "skipped"
        self.assertTrue(failures(needs))

    def test_failed_change_detection_blocks_merge(self):
        needs = results()
        needs["changes"]["result"] = "failure"
        self.assertTrue(failures(needs))

    def test_missing_dependency_blocks_merge(self):
        needs = results("backend")
        del needs["backend-unused-code"]
        self.assertTrue(failures(needs))

    def test_invalid_classification_blocks_merge(self):
        needs = results()
        del needs["changes"]["outputs"]["frontend"]
        self.assertTrue(failures(needs))

    def test_failure_is_never_accepted_as_an_unaffected_skip(self):
        needs = results()
        needs["backend-test"]["result"] = "failure"
        self.assertTrue(failures(needs))


if __name__ == "__main__":
    unittest.main()
