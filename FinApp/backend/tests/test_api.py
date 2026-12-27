"""HTTP API tests (FastAPI TestClient against a temporary demo database)."""
from __future__ import annotations

import base64
from decimal import Decimal

import pytest

from tests.support import make_settings

D = Decimal


def test_health(client):
    r = client.get("/api/health")
    assert r.status_code == 200
    assert r.json()["status"] == "ok"


def test_money_is_serialised_as_strings(client):
    k = client.get("/api/dashboard").json()["kpis"]
    assert isinstance(k["net_worth"], str)
    assert D(k["net_worth"]) == D("15310000")
    assert D(k["total_assets"]["value"]) == D("15630000")


def test_asset_crud_and_history(client):
    r = client.post("/api/assets", json={"asset_kind": "bank_account", "description": "API acct", "current_value": "1000"})
    assert r.status_code == 201, r.text
    aid = r.json()["id"]
    r = client.put(f"/api/assets/{aid}", json={"asset_kind": "bank_account", "description": "API acct", "current_value": "1200"})
    assert D(r.json()["current_value"]) == D("1200")
    assert len(client.get(f"/api/assets/{aid}/history").json()) == 2
    assert client.delete(f"/api/assets/{aid}").status_code == 200  # soft close
    assert client.get(f"/api/assets/{aid}").json()["active"] is False
    assert client.delete(f"/api/assets/{aid}", params={"permanent": "true"}).status_code == 200
    assert client.get(f"/api/assets/{aid}").status_code == 404


def test_validation_errors_are_422(client):
    r = client.post("/api/assets", json={"asset_kind": "bank_account", "description": "", "current_value": "x"})
    assert r.status_code == 422


def test_ownership_must_not_exceed_100(client):
    people = client.get("/api/people").json()
    r = client.post("/api/assets", json={
        "asset_kind": "investment", "description": "Joint", "current_value": "100",
        "ownership": [{"person_id": people[0]["id"], "share_percent": "70"}, {"person_id": people[1]["id"], "share_percent": "40"}],
    })
    assert r.status_code == 422


def test_fixed_deposit_endpoints(client):
    summary = client.get("/api/fixed-deposits/summary").json()
    assert D(summary["total_active_principal"]["value"] if isinstance(summary["total_active_principal"], dict)
             else summary["total_active_principal"]) == D("700000")
    est = client.post("/api/fixed-deposits/estimate", json={"principal": "100000", "interest_rate": "7",
                                                             "start_date": "2025-01-01", "maturity_date": "2026-01-01"})
    assert D(est.json()["expected_maturity_amount"]) == D("107185.90")


def test_expense_summary_and_trend(client):
    s = client.get("/api/expenses/summary").json()
    assert D(s["monthly_total"]) > 0
    t = client.get("/api/expenses/trend", params={"months": 6}).json()
    assert len(t["monthly"]) == 6


def test_scenarios_and_simulation(client):
    scs = client.get("/api/scenarios").json()
    assert len(scs) >= 3
    sim = client.get(f"/api/scenarios/{scs[0]['id']}/simulate").json()
    assert "metrics" in sim and sim["rows"]
    dup = client.post(f"/api/scenarios/{scs[0]['id']}/duplicate").json()
    assert dup["id"] != scs[0]["id"]
    assert client.patch(f"/api/scenarios/{dup['id']}", json={"name": "Renamed"}).json()["name"] == "Renamed"
    assert client.delete(f"/api/scenarios/{dup['id']}").status_code == 200


@pytest.mark.parametrize("fmt", ["csv", "json"])
def test_report_export(client, fmt):
    r = client.get("/api/reports/current_assets", params={"format": fmt})
    assert r.status_code == 200, r.text
    if fmt == "csv":
        assert "text/csv" in r.headers["content-type"]


def test_report_xlsx_export(client):
    pytest.importorskip("openpyxl")
    r = client.get("/api/reports/current_assets", params={"format": "xlsx"})
    assert r.status_code == 200
    assert r.content[:2] == b"PK"


def test_backup_create_list_download(client):
    b = client.post("/api/backups").json()
    names = [x["name"] for x in client.get("/api/backups").json()]
    assert b["name"] in names
    r = client.get(f"/api/backups/{b['name']}")
    assert r.status_code == 200
    assert r.content[:16] == b"SQLite format 3\x00"


def test_backup_names_cannot_escape_the_folder(client):
    r = client.get("/api/backups/..%2Ffinapp.db")
    assert r.status_code in (400, 404, 422)


def test_basic_auth_when_configured(tmp_path):
    pytest.importorskip("fastapi")
    from fastapi.testclient import TestClient

    from app.main import create_app

    app = create_app(make_settings(tmp_path, username="me", password="secret"))
    with TestClient(app) as c:
        assert c.get("/api/health").status_code == 200  # health stays open for monitoring
        assert c.get("/api/dashboard").status_code == 401
        token = base64.b64encode(b"me:secret").decode()
        assert c.get("/api/dashboard", headers={"Authorization": f"Basic {token}"}).status_code == 200


def test_spa_routes_do_not_collide_with_static_files(tmp_path):
    """/assets/... are app pages; built bundles live under /static (vite assetsDir)."""
    pytest.importorskip("fastapi")
    from fastapi.testclient import TestClient

    from app.main import create_app

    dist = tmp_path / "dist"
    (dist / "static").mkdir(parents=True)
    (dist / "index.html").write_text("<!doctype html><title>FinApp</title>", encoding="utf-8")
    (dist / "static" / "app.js").write_text("console.log(1)", encoding="utf-8")
    with TestClient(create_app(make_settings(tmp_path, frontend_dist=dist))) as c:
        for page in ("/", "/assets/fixed-deposits", "/assets/current", "/planning/withdrawal"):
            r = c.get(page)
            assert r.status_code == 200 and "FinApp" in r.text, page
        assert c.get("/static/app.js").text == "console.log(1)"
        assert c.get("/api/does-not-exist").status_code == 404
