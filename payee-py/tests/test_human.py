"""Offline: proof of human against a fake .asi reader and a fake Celo registry."""

import pytest

import asi_payee.human as human
from asi_payee import check_expected_payee, check_human, self_agent_link_key
from asi_payee.reader import RpcError, _sel
from asi_payee.verify import ASI_NAME_WRAPPER

NOW = 1_800_000_000
OWNER = "0x924F200B13B25Eef95022a8903CB428cF6371124"
OTHER = "0xA7F2B8A0Ba50b099Ee2ad16A91176bED96E103F7"
PAY = "0x209693Bc6afc0C5328bA36FaF03C514EF312287C"
ORIGIN = "https://test.asinames.xyz"


class FakeEth:
    timeout = 10.0

    def __init__(self, texts=None, expiry=NOW + 1000, owner=OWNER, log_keys=(), fail_logs=False):
        self.texts = texts or {}
        self.log_keys = list(log_keys)
        self.fail_logs = fail_logs
        self.expiry = expiry
        self.owner = owner

    def now(self):
        return NOW

    def text(self, _name, key):
        if key == "org.x402.origins":
            return ORIGIN
        return self.texts.get(key)

    def addr(self, _name, coin_type):
        return PAY.lower() if coin_type in (60, 0x80000000, 2147492101) else None

    def registry_owner(self, _name):
        return ASI_NAME_WRAPPER

    def wrapper_data(self, _name):
        return {"owner": self.owner or "0x" + "0" * 40, "fuses": 0, "expiry": self.expiry}

    def name_expires(self, _label):
        return self.expiry

    def extended_resolver(self, _name):
        return False

    def text_keys_with_prefix(self, _name, prefix):
        if self.fail_logs:
            raise RpcError("block range too large")
        return [k for k in self.log_keys if k.startswith(prefix)]


def fake_celo(monkeypatch, agent_keys=None, agents=None, fail=False):
    agent_keys = {k.lower(): v for k, v in (agent_keys or {}).items()}
    agents = agents or {}

    class FakeCelo:
        def __init__(self, *_a, **_k):
            pass

        def _call(self, _to, data):
            if fail:
                raise RpcError("429 Too Many Requests")
            sel, arg = data[:4], data[4:]
            word = lambda n: int(n).to_bytes(32, "big")
            if sel == _sel("getAgentId(bytes32)"):
                return word(agent_keys.get("0x" + arg[12:32].hex(), 0))
            a = agents.get(int.from_bytes(arg[:32], "big"))
            if sel == _sel("ownerOf(uint256)"):
                if not a:
                    raise RpcError("execution reverted", b"")
                return bytes(12) + bytes.fromhex(a["owner"][2:])
            if sel == _sel("hasHumanProof(uint256)"):
                return word(bool(a and a["has"]))
            if sel == _sel("isProofFresh(uint256)"):
                return word(bool(a and a["fresh"]))
            if sel == _sel("proofExpiresAt(uint256)"):
                return word(NOW + 99)
            raise AssertionError("unexpected call")

    monkeypatch.setattr(human, "AsiReader", FakeCelo)


GOOD = {7: {"owner": OWNER, "has": True, "fresh": True}}


def linked(i, network="celo"):
    return {self_agent_link_key(i, network): "1"}


def test_link_keys_match_the_typescript_sdk():
    assert self_agent_link_key(7) == "agent-registration[0x0001000002a4ec14ac3df9abf80d0f5c020c06b04cced27763355944][7]"
    assert self_agent_link_key(5, "celo-sepolia") == (
        "agent-registration[0x0001000003aa044c14043dacac8b0771dd5b444bcc88f2f8bbdbedd379][5]"
    )
    assert human.to_checksum(OTHER.lower()) == OTHER


def test_verified(monkeypatch):
    fake_celo(monkeypatch, agent_keys={OWNER: 7}, agents=GOOD)
    h = check_human("test.asi", FakeEth(texts=linked(7)))
    assert (h["verified"], h["reason"], h["agent_id"], h["agent_owner"], h["proof_expires_at"]) == (
        True, "human-verified", "7", OWNER, NOW + 99,
    )


def test_reasons(monkeypatch):
    fake_celo(monkeypatch, agent_keys={OWNER: 7}, agents=GOOD)
    assert check_human("test.asi", FakeEth(expiry=0))["reason"] == "not-registered"
    assert check_human("test.asi", FakeEth(expiry=NOW - 1))["reason"] == "name-expired"
    assert check_human("test.asi", FakeEth())["reason"] == "not-linked"
    assert check_human("test.asi", FakeEth(texts=linked(7, "celo-sepolia")))["reason"] == "not-linked"
    assert check_human("test.asi", FakeEth(texts=linked(8)), agent_id=8)["reason"] == "agent-not-found"


def test_no_agent(monkeypatch):
    fake_celo(monkeypatch)
    assert check_human("test.asi", FakeEth())["reason"] == "no-agent"


def test_someone_elses_proof_does_not_count(monkeypatch):
    fake_celo(monkeypatch, agents={5: {"owner": OTHER, "has": True, "fresh": True}})
    h = check_human("test.asi", FakeEth(texts=linked(5)), agent_id=5)
    assert (h["verified"], h["reason"], h["agent_owner"]) == (False, "owner-mismatch", OTHER)


def test_stale_or_missing_proof(monkeypatch):
    fake_celo(monkeypatch, agent_keys={OWNER: 7}, agents={7: {"owner": OWNER, "has": False, "fresh": False}})
    assert check_human("test.asi", FakeEth(texts=linked(7)))["reason"] == "no-human-proof"
    fake_celo(monkeypatch, agent_keys={OWNER: 7}, agents={7: {"owner": OWNER, "has": True, "fresh": False}})
    assert check_human("test.asi", FakeEth(texts=linked(7)))["reason"] == "proof-expired"


def test_failed_read_is_inconclusive(monkeypatch):
    fake_celo(monkeypatch, fail=True)
    h = check_human("test.asi", FakeEth(texts=linked(7)))
    assert (h["verified"], h["reason"]) == ("inconclusive", "read-failed")
    assert "429" in h["detail"]


def test_payee_human_field_is_informational(monkeypatch):
    fake_celo(monkeypatch, agent_keys={OWNER: 7}, agents=GOOD)
    plain = check_expected_payee("test.asi", ORIGIN + "/hello", "base", PAY, FakeEth(texts=linked(7)))
    assert plain["verdict"] is True and "human" not in plain
    v = check_expected_payee("test.asi", ORIGIN + "/hello", "base", PAY, FakeEth(texts=linked(7)), human=True)
    assert v["verdict"] is True and v["human"]["verified"] is True
    fake_celo(monkeypatch)
    v = check_expected_payee("test.asi", ORIGIN + "/hello", "base", PAY, FakeEth(), human=True)
    assert v["verdict"] is True and v["human"]["reason"] == "no-agent"


@pytest.mark.parametrize("name", ["vitalik.eth"])
def test_non_asi_is_inconclusive(monkeypatch, name):
    fake_celo(monkeypatch)
    assert check_human(name, FakeEth())["verified"] == "inconclusive"


def test_linked_mode_found_from_record_history(monkeypatch):
    fake_celo(monkeypatch, agents={12: {"owner": OWNER, "has": True, "fresh": True}})
    keys = ["org.x402.origins", self_agent_link_key(12), self_agent_link_key(3, "celo-sepolia")]
    h = check_human("test.asi", FakeEth(texts=linked(12), log_keys=keys))
    assert (h["verified"], h["agent_id"]) == (True, "12")
    assert check_human("test.asi", FakeEth(log_keys=keys))["reason"] == "not-linked"


def test_failed_history_scan_is_inconclusive(monkeypatch):
    fake_celo(monkeypatch)
    assert check_human("test.asi", FakeEth(fail_logs=True))["verified"] == "inconclusive"
