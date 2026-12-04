from fastapi.testclient import TestClient

from backend.app import app

client = TestClient(app)


def test_health_and_cpp17_core():
    res = client.get("/api/health")
    assert res.status_code == 200
    body = res.json()
    assert body["ok"] is True
    assert body["cpp17_core"]["available"] is True
    assert "4/4_ASSERTIONS_PASSED" in body["cpp17_core"]["banner"]


def test_warfarin_fluconazole_clopidogrel_catches_major_chains():
    res = client.post("/api/check", json={"drugs": ["warfarin", "fluconazole", "clopidogrel", "omeprazole"]})
    assert res.status_code == 200
    body = res.json()
    assert body["status"] == "MAJOR_CONFLICT_DETECTED"
    assert body["major_count"] >= 3


def test_safe_pair_zero_false_positives():
    res = client.post("/api/check", json={"drugs": ["metformin", "acetaminophen"]})
    assert res.status_code == 200
    body = res.json()
    assert body["status"] == "NO_KNOWN_FORMULARY_CONFLICT"
    assert len(body["chains"]) == 0


def test_unknown_drug_honestly_flagged():
    res = client.post("/api/check", json={"drugs": ["warfarin", "experimental-compound-x"]})
    assert res.status_code == 200
    body = res.json()
    assert "experimental-compound-x" in body["unknown_drugs"]
