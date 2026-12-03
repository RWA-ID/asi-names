"""Offline: a fake .asi chain, no network. Mirrors @asi-names/payee's unit tests, plus the reader."""

import asyncio

import pytest

from asi_payee import (
    ASI_NAME_WRAPPER,
    PARENT_CANNOT_CONTROL,
    acheck_expected_payee,
    check_expected_payee,
    coin_type_for,
    to_caip2,
    to_origin,
    verify_asi_payee,
)
from asi_payee.reader import UNSET_ERRORS, AsiReader, RpcError, _revert_data, dns_encode, namehash
from asi_payee.verify import SOLANA_MAINNET

NOW = 1_800_000_000
YEAR = 365 * 24 * 3600
DAY = 24 * 3600
PAY = "0x209693Bc6afc0C5328bA36FaF03C514EF312287C"
OTHER = "0x1111111111111111111111111111111111111111"
ORIGIN = "https://weather.example.com"
SOL = "AdjY2vkmKAQjK6Ddm68ZTf5wrSfrvBuYXjFBxx1gjwn1"


def b58decode(s):
    alphabet = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz"
    n = 0
    for c in s:
        n = n * 58 + alphabet.index(c)
    return n.to_bytes(32, "big")


SOL_HEX = "0x" + b58decode(SOL).hex()


def challenge(name, network="eip155:8453", pay_to=PAY):
    return {"accepts": [{"network": network, "payTo": pay_to}], "extensions": {"payee-name": {"info": {"name": name}}}}


class FakeReader:
    def __init__(self, sl_expiry=NOW + YEAR, fuses=PARENT_CANNOT_CONTROL, wrapper=ASI_NAME_WRAPPER,
                 texts=None, addrs=None, fail=None):
        self.sl_expiry, self.fuses, self.wrapper = sl_expiry, fuses, wrapper
        self.texts = {"org.x402.origins": ORIGIN} if texts is None else texts
        self.addrs = {0x80000000: PAY} if addrs is None else addrs
        self.fail = fail

    def now(self):
        return NOW

    def text(self, _name, key):
        if self.fail == "text":
            raise RpcError("429 too many requests")
        return self.texts.get(key)

    def addr(self, _name, coin_type):
        return self.addrs.get(coin_type)

    def registry_owner(self, _name):
        return self.wrapper

    def wrapper_data(self, _name):
        return {"owner": OTHER, "fuses": self.fuses, "expiry": NOW + YEAR}

    def name_expires(self, _label):
        return self.sl_expiry

    def extended_resolver(self, _name):
        return False


# --- the verdict logic (same cases as the TypeScript package) ----------------------------------

def test_bound_subname_default_evm_record_answers_for_base():
    [v] = verify_asi_payee(challenge("weather.agent.asi"), ORIGIN, FakeReader())
    assert v["verdict"] is True and v["reason"] == "payee-bound" and v["matched_by"] == "addr"
    assert v["parent_can_control"] is False


def test_subname_without_parent_cannot_control():
    [v] = verify_asi_payee(challenge("weather.agent.asi"), ORIGIN, FakeReader(fuses=0))
    assert v["parent_can_control"] is True


def test_wrapped_by_ens_namewrapper_is_not_wrapped_under_asi():
    [v] = verify_asi_payee(challenge("weather.agent.asi"), ORIGIN, FakeReader(wrapper="0xD4416b13d2b3a9aBae7AcD5D6C2BbDBE25686401"))
    assert v["parent_can_control"] is True


def test_grace_then_expired():
    [g] = verify_asi_payee(challenge("agent.asi"), ORIGIN, FakeReader(sl_expiry=NOW - 89 * DAY))
    assert g["verdict"] == "inconclusive" and g["reason"] == "name-in-grace"
    [e] = verify_asi_payee(challenge("agent.asi"), ORIGIN, FakeReader(sl_expiry=NOW - 91 * DAY))
    assert e["verdict"] is False and e["reason"] == "name-expired"


def test_unregistered_name_says_so():
    [v] = verify_asi_payee(challenge("agent.asi"), ORIGIN, FakeReader(sl_expiry=0))
    assert v["reason"] == "name-expired" and v["detail"]["got"] == "not registered"


def test_unnormalized_name_is_refused():
    [v] = verify_asi_payee(challenge("Agent.asi"), ORIGIN, FakeReader())
    assert v["reason"] == "name-not-normalized" and v["detail"]["expected"] == "agent.asi"


def test_eth_name_is_unsupported():
    [v] = verify_asi_payee(challenge("agent.eth"), ORIGIN, FakeReader())
    assert v["verdict"] == "inconclusive" and v["reason"] == "unsupported-name"


def test_no_extension_returns_none():
    assert verify_asi_payee({"accepts": [{"network": "eip155:8453", "payTo": PAY}]}, ORIGIN, FakeReader()) is None


def test_origin_not_listed():
    [v] = verify_asi_payee(challenge("agent.asi"), "https://lookalike.example.net/v1/x", FakeReader())
    assert v["verdict"] is False and v["reason"] == "origin-not-listed"


def test_origin_comparison_ignores_path_and_default_port():
    [v] = verify_asi_payee(challenge("agent.asi"), "https://WEATHER.example.com:443/v1/x?q=1", FakeReader())
    assert v["verdict"] is True


def test_payto_swapped():
    [v] = verify_asi_payee(challenge("agent.asi", pay_to=OTHER), ORIGIN, FakeReader())
    assert v["verdict"] is False and v["reason"] == "payto-not-listed" and v["detail"]["field"] == "payTo"


def test_payto_matched_by_list_case_insensitive():
    r = FakeReader(addrs={}, texts={"org.x402.origins": ORIGIN, "org.x402.payto": f"eip155:8453:{OTHER.upper().replace('0X', '0x')}"})
    [v] = verify_asi_payee(challenge("agent.asi", pay_to=OTHER), ORIGIN, r)
    assert v["verdict"] is True and v["matched_by"] == "org.x402.payto"


def test_network_with_no_payee_listed():
    r = FakeReader(addrs={}, texts={"org.x402.origins": ORIGIN})
    [v] = verify_asi_payee(challenge("agent.asi"), ORIGIN, r)
    assert v["reason"] == "payto-not-listed" and v["detail"]["got"] == "none listed"


def test_no_records():
    [v] = verify_asi_payee(challenge("agent.asi"), ORIGIN, FakeReader(texts={}, addrs={}))
    assert v["verdict"] == "inconclusive" and v["reason"] == "no-records"


def test_solana_record_matches_base58_payto():
    r = FakeReader(addrs={501: SOL_HEX})
    [v] = verify_asi_payee(challenge("agent.asi", network=SOLANA_MAINNET, pay_to=SOL), ORIGIN, r)
    assert v["verdict"] is True and v["matched_by"] == "addr"


def test_failed_read_is_inconclusive_never_a_refusal_reason():
    [v] = verify_asi_payee(challenge("agent.asi"), ORIGIN, FakeReader(fail="text"))
    assert v["verdict"] == "inconclusive" and v["reason"] == "resolution-failed"


def test_one_verdict_per_accept():
    pr = {"accepts": [{"network": "eip155:8453", "payTo": PAY}, {"network": "eip155:8453", "payTo": OTHER}],
          "extensions": {"payee-name": {"info": {"name": "agent.asi"}}}}
    vs = verify_asi_payee(pr, ORIGIN, FakeReader())
    assert [v["verdict"] for v in vs] == [True, False] and [v["accepts_index"] for v in vs] == [0, 1]


# --- buyer-configured payee (x402 v1 network names) --------------------------------------------

def test_check_expected_payee_with_v1_network_name():
    v = check_expected_payee("agent.asi", f"{ORIGIN}/v1/x", "base", PAY, FakeReader())
    assert v["verdict"] is True
    v = check_expected_payee("agent.asi", f"{ORIGIN}/v1/x", "base", OTHER, FakeReader())
    assert v["reason"] == "payto-not-listed"


def test_acheck_expected_payee():
    v = asyncio.run(acheck_expected_payee("agent.asi", ORIGIN, "eip155:8453", PAY, FakeReader()))
    assert v["verdict"] is True


def test_v1_names_map_to_caip2():
    assert to_caip2("base") == "eip155:8453"
    assert to_caip2("base-sepolia") == "eip155:84532"
    assert to_caip2("eip155:4663") == "eip155:4663"


def test_coin_types():
    assert coin_type_for("eip155:1") == 60
    assert coin_type_for("eip155:8453") == 0x80000000 | 8453
    assert coin_type_for(SOLANA_MAINNET) == 501
    assert coin_type_for("xrpl:0") is None


def test_to_origin():
    assert to_origin("https://Test.AsiNames.xyz/hello") == "https://test.asinames.xyz"
    assert to_origin("http://a.example:8080/x") == "http://a.example:8080"
    assert to_origin("ftp://a.example") is None
    assert to_origin("not a url") is None


def test_origin_must_be_absolute():
    with pytest.raises(TypeError):
        verify_asi_payee(challenge("agent.asi"), "/relative", FakeReader())


# --- reader encoding and error classification --------------------------------------------------

def test_namehash_and_dns_encoding():
    assert namehash("asi").hex() == "bc2f332e8aea2d6fa479b875008d7cae2a833e44b2bd61f1335c3f923ce88a1e"
    assert dns_encode("a.asi").hex() == "01610361736900"


def test_unset_errors_are_the_three_universal_resolver_errors():
    assert sorted(UNSET_ERRORS.values()) == ["ResolverNotContract", "ResolverNotFound", "UnsupportedResolverProfile"]


def test_revert_vs_outage():
    assert _revert_data({"code": 3, "message": "execution reverted", "data": "0x77209fe8"}) == bytes.fromhex("77209fe8")
    assert _revert_data({"code": -32000, "message": "execution reverted"}) == b""
    assert _revert_data({"code": 429, "message": "Too Many Requests"}) is None


def test_unset_revert_reads_as_none_and_other_reverts_raise():
    class R(AsiReader):
        def __init__(self, revert):
            super().__init__("http://unused")
            self.revert = revert

        def _call(self, to, data):
            raise RpcError("reverted", self.revert)

    not_found = next(k for k, v in UNSET_ERRORS.items() if v == "ResolverNotFound")
    assert R(not_found + bytes(64)).text("x.asi", "k") is None
    with pytest.raises(RpcError):
        R(bytes.fromhex("deadbeef")).text("x.asi", "k")  # e.g. ResolverError: a failure, not "unset"
