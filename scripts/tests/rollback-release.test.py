import importlib.util
import json
import tempfile
import unittest
from pathlib import Path
from unittest import mock


SCRIPT_PATH = Path(__file__).resolve().parent.parent / "rollback-release.py"
SPEC = importlib.util.spec_from_file_location("rollback_release", SCRIPT_PATH)
rollback = importlib.util.module_from_spec(SPEC)
assert SPEC and SPEC.loader
SPEC.loader.exec_module(rollback)


class RollbackReleaseUnitTests(unittest.TestCase):
    def test_commit_validation_rejects_mutable_tags_and_short_ids(self):
        good = "7bf27fe9c3bf9ba0af10ac36e328d9b3d808da7c"
        self.assertEqual(rollback.validate_commit(good), good)
        for bad in ("latest", "main", "7bf27fe9", "HEAD", good.upper(), "", good + "x"):
            with self.assertRaises(rollback.RollbackError):
                rollback.validate_commit(bad)

    def test_predeploy_tag_is_deterministic_and_immutable(self):
        commit = "7bf27fe9c3bf9ba0af10ac36e328d9b3d808da7c"
        tag, iso = rollback.make_predeploy_tag("2026-12-16 16:50:27", commit)
        self.assertEqual(tag, "predeploy-20261216T165027Z-7bf27fe9c3bf")
        self.assertEqual(iso, "2026-12-16T16:50:27Z")
        self.assertRegex(tag, rollback.TAG_RE)
        with self.assertRaises(rollback.RollbackError):
            rollback.make_predeploy_tag("not-a-timestamp", commit)

    def test_host_prune_cron_guard_detects_destructive_all_prune(self):
        with tempfile.TemporaryDirectory() as td:
            cron = Path(td) / "docker-image-prune"
            cron.write_text(
                "0 0 * * * root docker image prune -af --filter \"until=24h\"\n",
                encoding="utf-8",
            )
            info = rollback.check_host_prune_cron(cron)
            self.assertFalse(info["safe"])
            self.assertEqual(len(info["unsafe_lines"]), 1)
            with self.assertRaises(rollback.RollbackError):
                rollback.assert_host_prune_safe(cron)

            cron.write_text(
                "0 0 * * * root sleep 5 && docker image prune -f --filter \"until=24h\" > /dev/null 2>&1\n",
                encoding="utf-8",
            )
            info_safe = rollback.check_host_prune_cron(cron)
            self.assertTrue(info_safe["safe"])
            self.assertEqual(rollback.assert_host_prune_safe(cron)["safe"], True)

            cron.write_text(
                "0 0 * * * root docker image prune --all --filter \"until=24h\"\n",
                encoding="utf-8",
            )
            self.assertFalse(rollback.check_host_prune_cron(cron)["safe"])

    def test_restore_override_uses_immutable_tags_and_disables_startup_db_sync(self):
        entry = {
            "project": "k10fyzmeoemrg9agnrr90zfk",
            "deployment_id": 1554,
            "deployment_uuid": "lktfiyrqixuh9yxkcvryc1zr",
            "role": "previous",
            "commit": "83a08ca98a7d3a6a6badbd92a3ba04db05402242",
            "services": {
                "frontend": {
                    "retained_ref": "k10fyzmeoemrg9agnrr90zfk_frontend:predeploy-20261216T163225Z-83a08ca98a7d",
                    "image_id": "sha256:" + "a" * 64,
                },
                "backend": {
                    "retained_ref": "k10fyzmeoemrg9agnrr90zfk_backend:predeploy-20261216T163225Z-83a08ca98a7d",
                    "image_id": "sha256:" + "b" * 64,
                },
            },
        }
        yaml = rollback.generate_override_yaml(entry)
        self.assertIn("image: \"k10fyzmeoemrg9agnrr90zfk_frontend:predeploy-20261216T163225Z-83a08ca98a7d\"", yaml)
        self.assertIn("image: \"k10fyzmeoemrg9agnrr90zfk_backend:predeploy-20261216T163225Z-83a08ca98a7d\"", yaml)
        self.assertEqual(yaml.count("pull_policy: never"), 2)
        self.assertIn('COURTZON_SKIP_STARTUP_DB_SYNC: "1"', yaml)
        self.assertNotIn("mysql:", yaml)
        self.assertNotIn("redis:", yaml)
        self.assertNotIn("build:", yaml)

    def test_manifest_entry_validation_rejects_missing_and_mutable_entries(self):
        bad_entry = {
            "project": "k10fyzmeoemrg9agnrr90zfk",
            "role": "previous",
            "commit": "latest",
            "services": {
                "frontend": {"source_ref": "frontend:latest", "retained_ref": "frontend:latest", "image_id": "bad", "tag": "latest", "repo_digests": []},
                "backend": {"source_ref": "backend:latest", "retained_ref": "backend:latest", "image_id": "bad", "tag": "latest", "repo_digests": []},
            },
        }
        errors = rollback.verify_manifest_entry(bad_entry, "k10fyzmeoemrg9agnrr90zfk", verify_images=False)
        joined = "\n".join(errors)
        self.assertIn("mutable or invalid commit", joined)
        self.assertIn("invalid image_id", joined)
        self.assertIn("invalid immutable tag", joined)
        self.assertIn("missing repo digests", joined)

    def test_select_entry_supports_current_previous_and_deployment_id(self):
        manifest = {
            "deployments": [
                {"deployment_id": 3, "role": "current"},
                {"deployment_id": 2, "role": "previous"},
                {"deployment_id": 1, "role": "previous_2"},
            ]
        }
        self.assertEqual(rollback.select_entry(manifest, "previous", None)["deployment_id"], 2)
        self.assertEqual(rollback.select_entry(manifest, "current", None)["deployment_id"], 3)
        self.assertEqual(rollback.select_entry(manifest, None, 1)["deployment_id"], 1)
        with self.assertRaises(rollback.RollbackError):
            rollback.select_entry(manifest, None, 999)

    def test_retained_tag_creation_refuses_collision_and_verifies_id(self):
        with mock.patch.object(rollback, "inspect_image", return_value={"id": "sha256:" + "c" * 64}):
            with self.assertRaises(rollback.RollbackError):
                rollback.create_or_verify_retained_tag(
                    "repo:abc", "repo:predeploy-x", "sha256:" + "d" * 64
                )
        calls = []
        created = {"value": False}
        def fake_inspect(ref):
            calls.append(("inspect", ref))
            if ref.startswith("repo:predeploy") and created["value"]:
                return {"id": "sha256:" + "e" * 64}
            return None
        def fake_docker(args, what):
            calls.append(("docker", args))
            if args[:1] == ["tag"]:
                created["value"] = True
            return mock.Mock(stdout="")
        with mock.patch.object(rollback, "inspect_image", side_effect=fake_inspect), \
             mock.patch.object(rollback, "docker_check", side_effect=fake_docker):
            rollback.create_or_verify_retained_tag(
                "repo:abc", "repo:predeploy-x", "sha256:" + "e" * 64
            )
        self.assertIn(("docker", ["tag", "repo:abc", "repo:predeploy-x"]), calls)

    def test_already_verified_retained_tag_is_idempotent_without_retagging(self):
        expected = "sha256:" + "f" * 64
        with mock.patch.object(rollback, "inspect_image", return_value={"id": expected}), \
             mock.patch.object(rollback, "docker_check") as dc:
            rollback.create_or_verify_retained_tag("repo:abc", "repo:predeploy-x", expected)
            dc.assert_not_called()


if __name__ == "__main__":
    unittest.main()
