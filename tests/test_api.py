from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)


def test_healthz_lists_platforms():
    response = client.get("/healthz")
    assert response.status_code == 200
    body = response.json()
    assert body["ok"] is True
    assert "instagram" in body["platforms"]


def test_index_is_served():
    response = client.get("/")
    assert response.status_code == 200
    assert "Social Post Preview" in response.text


def test_preview_returns_every_platform():
    response = client.post("/api/preview", json={"text": "hello world"})
    assert response.status_code == 200
    body = response.json()
    assert body["chars"] == 11
    assert len(body["platforms"]) >= 6
    assert all("feedText" in p for p in body["platforms"])
    assert any(p["reels"] for p in body["platforms"])


def test_preview_can_be_narrowed():
    response = client.post("/api/preview", json={"text": "hi", "platforms": ["x"]})
    assert response.status_code == 200
    assert [p["key"] for p in response.json()["platforms"]] == ["x"]


def test_unknown_platform_is_rejected():
    response = client.post("/api/preview", json={"text": "hi", "platforms": ["myspace"]})
    assert response.status_code == 422


def test_oversized_text_is_rejected():
    response = client.post("/api/preview", json={"text": "x" * 100_001})
    assert response.status_code == 422
