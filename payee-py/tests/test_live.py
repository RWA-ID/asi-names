"""Live: reads Ethereum mainnet and https://test.asinames.xyz. Run with
ASI_RPC_URL=<mainnet RPC> pytest -m live
"""

import base64
import json
import os
import urllib.error
import urllib.request

import pytest

from asi_payee import AsiReader, check_expected_payee, verify_asi_payee
from asi_payee.verify import SOLANA_MAINNET

pytestmark = pytest.mark.live

RPC = os.environ.get("ASI_RPC_URL", "https://ethereum-rpc.publicnode.com")
AGENT = "0x924F200B13B25Eef95022a8903CB428cF6371124"  # Privy agent wallet that owns test.asi
AGENT_SOL = "AdjY2vkmKAQjK6Ddm68ZTf5wrSfrvBuYXjFBxx1gjwn1"
URL = "https://test.asinames.xyz/hello"


@pytest.fixture(scope="module")
def reader():
    return AsiReader(RPC)


@pytest.fixture(scope="module")
def live_402():
    try:
        urllib.request.urlopen(urllib.request.Request(URL, headers={"user-agent": "asi-payee-test"}), timeout=15)
    except urllib.error.HTTPError as err:
        assert err.code == 402
        return json.loads(base64.b64decode(err.headers["PAYMENT-REQUIRED"]))
    pytest.fail("expected a 402")


def test_live_402_as_served_pays(live_402, reader):
    assert live_402["extensions"]["payee-name"]["info"]["name"] == "test.asi"
    [v] = verify_asi_payee(live_402, URL, reader)
    assert v["verdict"] is True and v["matched_by"] == "addr", v
    assert v["parent_can_control"] is False and v["expires_at"].startswith("2027-12-03")


def test_live_402_payto_swapped(live_402, reader):
    pr = {**live_402, "accepts": [{**a, "payTo": "0x000000000000000000000000000000000000dEaD"} for a in live_402["accepts"]]}
    [v] = verify_asi_payee(pr, URL, reader)
    assert v["verdict"] is False and v["reason"] == "payto-not-listed", v


def test_live_402_other_origin(live_402, reader):
    [v] = verify_asi_payee(live_402, "https://evil.example/hello", reader)
    assert v["verdict"] is False and v["reason"] == "origin-not-listed", v


def test_buyer_configured_payee_v1_network(reader):
    assert check_expected_payee("test.asi", URL, "base", AGENT, reader)["verdict"] is True
    assert check_expected_payee("test.asi", URL, "base", "0x000000000000000000000000000000000000dEaD", reader)["reason"] == "payto-not-listed"


def test_solana_record(reader):
    v = check_expected_payee("test.asi", URL, SOLANA_MAINNET, AGENT_SOL, reader)
    assert v["verdict"] is True and v["matched_by"] == "addr", v


def test_unregistered_name(reader):
    v = check_expected_payee("this-name-is-not-registered-x7.asi", URL, "base", AGENT, reader)
    assert v["verdict"] is False and v["reason"] == "name-expired" and v["detail"]["got"] == "not registered", v


def test_unreachable_rpc_is_inconclusive():
    v = check_expected_payee("test.asi", URL, "base", AGENT, AsiReader("https://127.0.0.1:9/", timeout=2))
    assert v["verdict"] == "inconclusive" and v["reason"] == "resolution-failed", v
