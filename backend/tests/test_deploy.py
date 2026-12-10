"""ההכנה ל-Google Cloud Run: ה-Dockerfile שלם ומאזין ל-$PORT, מה שנשלח לבנייה מצומצם, וה-workflow מגדיר את השירות."""

from __future__ import annotations

import json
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


def test_python_installs_are_locked():
    """The image and CI install with the committed constraints, which pin every package (runtime and dev) exactly."""
    constraints = (ROOT / "backend" / "constraints.txt").read_text(encoding="utf-8")
    pins = [line for line in constraints.splitlines() if line and not line.startswith(("#", " "))]
    assert pins and all(re.fullmatch(r"[\w.-]+==[\w.+!-]+", line) for line in pins), pins
    names = {line.split("==")[0].lower() for line in pins}
    declared = (ROOT / "backend" / "pyproject.toml").read_text(encoding="utf-8")
    wanted = (
        "fastapi",
        "uvicorn",
        "numpy",
        "pandas",
        "pyyaml",
        "google-cloud-storage",
        "highspy",
        "tz-osemosys",
        "pytest",
        "pytest-cov",
    )
    for dep in wanted:
        assert dep in names, dep
    assert "highspy==1.14.0" in declared and "highspy==1.14.0" in constraints
    assert "-c backend/constraints.txt" in dockerfile()
    ci = (ROOT / ".github" / "workflows" / "ci.yml").read_text(encoding="utf-8")
    assert "-c ${{ matrix.constraints }}" in ci  # the python job runs in backend/; one pinned set per Python version
    # coverage is reported in the log of both jobs; it has no threshold, so it cannot fail a run by itself
    assert "npm run coverage" in ci and "--cov=energy_model" in ci and "--cov-fail-under" not in ci


def test_base_images_are_pinned_by_digest():
    """A tag moves; a digest does not. The tag stays in a comment so a human can see what it stands for."""
    lines = dockerfile().splitlines()
    froms = [i for i, line in enumerate(lines) if line.startswith("FROM ")]
    assert len(froms) == 2
    for i in froms:
        tag = re.match(r"FROM ([\w.-]+:[\w.-]+)@sha256:[0-9a-f]{64}( AS \w+)?$", lines[i])
        assert tag, lines[i]
        # a Dockerfile comment must be on its own line, so the tag the digest stands for sits just above
        assert lines[i - 1].startswith("# " + tag.group(1)), lines[i - 1]


def test_vite_node_is_declared():
    """Four npm scripts run through `vite-node`; relying on vitest to install it breaks them silently."""
    pkg = json.loads((ROOT / "package.json").read_text(encoding="utf-8"))
    assert "vite-node" in pkg["devDependencies"]
    assert re.match(r">=\d+", pkg["engines"]["node"])
    for script in pkg["scripts"].values():
        assert "vite-node" not in script or "vite-node" in pkg["devDependencies"]


def _workflow(name: str) -> dict:
    return yaml.safe_load((ROOT / ".github" / "workflows" / name).read_text(encoding="utf-8"))


def test_build_uploads_leave_secrets_and_editor_files_out():
    for name in (".dockerignore", ".gcloudignore"):
        lines = set((ROOT / name).read_text(encoding="utf-8").splitlines())
        for needed in (".env*", ".claude", ".vscode"):
            assert needed in lines, (name, needed)
    git = set((ROOT / ".gitignore").read_text(encoding="utf-8").splitlines())
    for needed in (".env*", ".DS_Store", "coverage/", ".pytest_cache", ".ruff_cache"):
        assert needed in git, needed


def test_ci_runs_once_per_change_and_tests_both_pythons():
    ci = _workflow("ci.yml")
    triggers = ci.get("on") or ci[True]  # PyYAML reads the key `on` as True
    assert triggers["push"]["branches"] == ["main"] and "pull_request" in triggers
    matrix = ci["jobs"]["python"]["strategy"]["matrix"]["include"]
    assert {m["python"] for m in matrix} == {"3.11", "3.12"}
    for m in matrix:
        constraints = ROOT / "backend" / m["constraints"]
        assert constraints.exists(), m
        assert f"Python {m['python']}" in constraints.read_text(encoding="utf-8").splitlines()[0]
    smoke = next(s["run"] for s in ci["jobs"]["docker"]["steps"] if s.get("name") == "smoke test")
    assert "exit 1" in smoke  # a health check that never answers fails the job


def test_a_running_deploy_is_not_cancelled_and_the_bucket_is_not_in_the_script():
    wf = _workflow("deploy-cloud-run.yml")
    assert wf["concurrency"]["cancel-in-progress"] is False
    assert wf["jobs"]["deploy"]["env"]["STATE_BUCKET"] == "${{ vars.STATE_BUCKET }}"
    for step in wf["jobs"]["deploy"]["steps"]:
        assert "${{ vars." not in step.get("run", ""), step.get("name")  # values reach scripts through env:
    health = next(s["run"] for s in wf["jobs"]["deploy"]["steps"] if s.get("name") == "health")
    assert "stateMirror" in health and "stateRestore" in health


def test_dependabot_covers_the_three_ecosystems():
    cfg = yaml.safe_load((ROOT / ".github" / "dependabot.yml").read_text(encoding="utf-8"))
    assert {u["package-ecosystem"] for u in cfg["updates"]} == {"npm", "pip", "github-actions"}
    assert all(u["schedule"]["interval"] == "weekly" for u in cfg["updates"])
