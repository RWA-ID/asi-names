"""Verify x402 payees by their .asi name.

Two ways in:

* ``verify_asi_payee(payment_required, origin, source)``: the seller's 402 declares its name in
  the ``payee-name`` extension (x402 v2). Same verdicts as ``@asi-names/payee`` in TypeScript.
* ``check_expected_payee(name, url, network, pay_to, source)``: the buyer's own config names the
  payee, so it works with x402 v1 too. The seller declares nothing; the name's records decide.

``source`` is a mainnet JSON-RPC URL or a Reader. Only read-only ``eth_call``s are made.
"""

from __future__ import annotations

import asyncio
from typing import Any, List, Mapping, Optional, Union

from .human import SELF_AGENT_REGISTRIES, HumanProof, check_human, self_agent_link_key
from .reader import AsiReader
from .verify import (
    ASI_BASE_REGISTRAR,
    ASI_GRACE_PERIOD,
    ASI_NAME_WRAPPER,
    ASI_REGISTRY,
    ASI_UNIVERSAL_RESOLVER,
    EXTENSION_KEY,
    ORIGINS_KEY,
    PARENT_CANNOT_CONTROL,
    PAYTO_KEY,
    SOLANA_MAINNET,
    Reader,
    Verdict,
    coin_type_for,
    declared_name,
    to_origin,
    verify_payee,
)

__version__ = "0.2.0"

Source = Union[str, Reader]

#: x402 v1 network names -> CAIP-2 (v2 already uses CAIP-2 and passes through unchanged).
V1_NETWORKS = {
    "ethereum": "eip155:1",
    "sepolia": "eip155:11155111",
    "base": "eip155:8453",
    "base-sepolia": "eip155:84532",
    "optimism": "eip155:10",
    "arbitrum": "eip155:42161",
    "polygon": "eip155:137",
    "polygon-amoy": "eip155:80002",
    "avalanche": "eip155:43114",
    "avalanche-fuji": "eip155:43113",
    "sei": "eip155:1329",
    "sei-testnet": "eip155:1328",
    "iotex": "eip155:4689",
    "solana": SOLANA_MAINNET,
}


def to_caip2(network: str) -> str:
    """A v1 network name ("base") as its CAIP-2 id ("eip155:8453"); CAIP-2 ids pass through."""
    return V1_NETWORKS.get(network, network)


def _reader(source: Source) -> Reader:
    return AsiReader(source) if isinstance(source, str) else source


HumanOption = Union[bool, Mapping[str, Any]]


def _with_human(verdicts: Optional[List[Verdict]], name: Optional[str], source: Source, human: HumanOption) -> Optional[List[Verdict]]:
    """Attach ``human`` (see ``check_human``) to each verdict. ``verdict`` itself never changes."""
    if not verdicts or not human or not name or verdicts[0].get("reason") == "unsupported-name":
        return verdicts
    opts = dict(human) if isinstance(human, Mapping) else {}
    proof = check_human(name, source, **opts)
    return [{**v, "human": proof} for v in verdicts]


def verify_asi_payee(
    payment_required: Mapping[str, Any], origin: str, source: Source, human: HumanOption = False
) -> Optional[List[Verdict]]:
    """Verify a 402 challenge's ``payee-name`` declaration of a .asi name.

    :param payment_required: the decoded 402 (``accepts`` with ``network``/``payTo``, ``extensions``)
    :param origin: the origin the client actually contacted, from its own request URL.
        Never ``resource.url``: the server writes that.
    :returns: one verdict per entry in ``accepts``, or None when the 402 declares no name.
        A name outside .asi gets ``unsupported-name``.
    :param human: True (or ``check_human`` keyword options such as ``{"network": "celo-sepolia"}``)
        to add ``human``, the name's proof of human, to each verdict. Informational: it never
        changes ``verdict``; requiring it is your policy. Costs a few Celo reads.
    """
    pr = dict(payment_required)
    pr["accepts"] = [{**a, "network": to_caip2(str(a.get("network")))} for a in pr.get("accepts") or []]
    reader = _reader(source)
    return _with_human(verify_payee(pr, origin, reader), declared_name(pr), reader, human)


def check_expected_payee(
    name: str, url: str, network: str, pay_to: str, source: Source, human: HumanOption = False
) -> Verdict:
    """Check one payment against a payee name the buyer configured.

    Pays only if ``name``'s records list the origin of ``url`` (``org.x402.origins``) and
    ``pay_to`` for ``network`` (its address record, or ``org.x402.payto``). ``verdict`` is True,
    False or "inconclusive"; anything but True means do not pay. ``human``: as in
    ``verify_asi_payee``; to require a verified human, also check ``v["human"]["verified"] is True``.
    """
    pr = {
        "accepts": [{"network": to_caip2(network), "payTo": pay_to}],
        "extensions": {EXTENSION_KEY: {"info": {"name": name}}},
    }
    reader = _reader(source)
    return _with_human(verify_payee(pr, url, reader), name, reader, human)[0]


async def acheck_expected_payee(
    name: str, url: str, network: str, pay_to: str, source: Source, human: HumanOption = False
) -> Verdict:
    """``check_expected_payee`` for async callers (runs the blocking reads in a thread)."""
    return await asyncio.to_thread(check_expected_payee, name, url, network, pay_to, source, human)


async def averify_asi_payee(
    payment_required: Mapping[str, Any], origin: str, source: Source, human: HumanOption = False
) -> Optional[List[Verdict]]:
    """``verify_asi_payee`` for async callers."""
    return await asyncio.to_thread(verify_asi_payee, payment_required, origin, source, human)


async def acheck_human(name: str, source: Source, **opts: Any) -> HumanProof:
    """``check_human`` for async callers."""
    return await asyncio.to_thread(check_human, name, source, **opts)


__all__ = [
    "AsiReader",
    "Reader",
    "Verdict",
    "verify_asi_payee",
    "averify_asi_payee",
    "check_expected_payee",
    "acheck_expected_payee",
    "verify_payee",
    "check_human",
    "acheck_human",
    "self_agent_link_key",
    "SELF_AGENT_REGISTRIES",
    "HumanProof",
    "to_caip2",
    "to_origin",
    "coin_type_for",
    "declared_name",
    "V1_NETWORKS",
    "EXTENSION_KEY",
    "ORIGINS_KEY",
    "PAYTO_KEY",
    "PARENT_CANNOT_CONTROL",
    "ASI_REGISTRY",
    "ASI_BASE_REGISTRAR",
    "ASI_NAME_WRAPPER",
    "ASI_UNIVERSAL_RESOLVER",
    "ASI_GRACE_PERIOD",
]
