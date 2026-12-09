"""ההכנה ל-Google Cloud Run: ה-Dockerfile שלם ומאזין ל-$PORT, מה שנשלח לבנייה מצומצם, וה-workflow מגדיר את השירות."""

from __future__ import annotations

import re
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parents[2]


def dockerfile() -> str:
    return (ROOT / "Dockerfile").read_text(encoding="utf-8")


def test_every_copy_source_exists():
    for line in dockerfile().splitlines():
        if line.startswith("COPY ") and "--from=" not in line:
            for src in line.split()[1:-1]:
                if "[" in src:  # an optional glob (build-version.txt, written only by the Cloud Run deploy)
                    continue
                assert (ROOT / src).exists(), src


def test_the_image_listens_on_port():
    text = dockerfile()
    cmd = next(line for line in text.splitlines() if line.startswith("CMD "))
    assert '--port "$PORT"' in cmd and cmd.startswith("CMD exec ")  # shell form; exec passes SIGTERM to uvicorn
    assert "PORT=7860" in text  # the default when nothing sets it


def test_build_uploads_leave_local_files_out():
    for name in (".dockerignore", ".gcloudignore"):
        lines = set((ROOT / name).read_text(encoding="utf-8").splitlines())
        for needed in ("node_modules", "dist", "**/.venv", "**/__pycache__", "backend/var"):
            assert needed in lines, (name, needed)
        # .gcloudignore has gitignore rules: a bare name matches at any depth, so `data` would also drop src/data.
        # Root-only entries must be anchored (`/data`).
        src_dirs = {p.name for p in (ROOT / "src").iterdir() if p.is_dir()}
        assert not src_dirs & lines, (name, src_dirs & lines)
    # nothing the Dockerfile copies is ignored
    ignored = set((ROOT / ".dockerignore").read_text(encoding="utf-8").splitlines())
    for line in dockerfile().splitlines():
        if line.startswith("COPY ") and "--from=" not in line:
            for src in line.split()[1:-1]:
                assert src not in ignored, src


def test_cloud_run_workflow():
    wf = yaml.safe_load((ROOT / ".github" / "workflows" / "deploy-cloud-run.yml").read_text(encoding="utf-8"))
    steps = wf["jobs"]["deploy"]["steps"]
    deploy = next(s["run"] for s in steps if s.get("name") == "deploy")
    for flag in ("--source .", "--max-instances 1", "--min-instances 0", "--timeout 3600", "RUN_IN_REQUEST=1"):
        assert flag in deploy, flag
    assert "RUN_TOKEN=run-token:latest" in deploy
    # Workload Identity Federation, no stored key: only the deploy job may mint the identity token
    assert "id-token" not in wf["permissions"]
    assert wf["jobs"]["deploy"]["permissions"]["id-token"] == "write"
    assert wf["jobs"]["deploy"]["permissions"]["contents"] == "read"
    assert "vars.GCP_PROJECT" in wf["jobs"]["deploy"]["if"]


WORKFLOWS = sorted((ROOT / ".github" / "workflows").glob("*.yml"))


def test_every_action_is_pinned_to_a_commit():
    """A tag can be moved to other code; a commit SHA cannot. The version stays in a comment for humans."""
    uses = []
    for path in WORKFLOWS:
        for line in path.read_text(encoding="utf-8").splitlines():
            m = re.match(r"\s*-?\s*uses:\s*(\S+)(.*)", line)
            if m:
                uses.append((path.name, m.group(1), m.group(2)))
    assert uses  # the regex must find them
    for name, ref, comment in uses:
        assert re.fullmatch(r"[\w.-]+/[\w.-]+(/[\w./-]+)?@[0-9a-f]{40}", ref), (name, ref)
        assert re.search(r"#\s*v\d+(\.\d+)*", comment), (name, ref, "keep the version in a comment")


def test_only_jobs_that_need_it_get_the_identity_token():
    for path in WORKFLOWS:
        wf = yaml.safe_load(path.read_text(encoding="utf-8"))
        assert "id-token" not in (wf.get("permissions") or {}), path.name
