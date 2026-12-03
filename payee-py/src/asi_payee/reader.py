"""A Reader over the .asi contracts on Ethereum mainnet, using plain JSON-RPC (stdlib only).

Records are read through the .asi UniversalResolver, never ENS's: a .asi name does not exist in
the ENS registry. Unset records come back as None; a failed or throttled read raises, so the
verifier reports "resolution-failed" instead of mistaking an outage for "origin not listed".
"""

from __future__ import annotations

import json
import urllib.request
from typing import Any, Dict, Optional, Union

from Crypto.Hash import keccak

from .verify import ASI_BASE_REGISTRAR, ASI_NAME_WRAPPER, ASI_REGISTRY, ASI_UNIVERSAL_RESOLVER


def keccak256(data: bytes) -> bytes:
    return keccak.new(digest_bits=256, data=data).digest()


def namehash(name: str) -> bytes:
    node = b"\0" * 32
    if name:
        for label in reversed(name.split(".")):
            node = keccak256(node + keccak256(label.encode()))
    return node


def labelhash(label: str) -> bytes:
    return keccak256(label.encode())


def dns_encode(name: str) -> bytes:
    out = b""
    for label in name.split("."):
        b = label.encode()
        if not 0 < len(b) < 256:
            raise ValueError(f"bad label in {name!r}")
        out += bytes([len(b)]) + b
    return out + b"\0"


def _sel(signature: str) -> bytes:
    return keccak256(signature.encode())[:4]


def _word(n: int) -> bytes:
    return n.to_bytes(32, "big")


def _dyn(b: bytes) -> bytes:
    return _word(len(b)) + b + b"\0" * (-len(b) % 32)


# Calldata builders -----------------------------------------------------------------------------

def _text_call(node: bytes, key: str) -> bytes:
    return _sel("text(bytes32,string)") + node + _word(0x40) + _dyn(key.encode())


def _addr_call(node: bytes, coin_type: int) -> bytes:
    return _sel("addr(bytes32,uint256)") + node + _word(coin_type)


def _resolve_call(name: str, data: bytes) -> bytes:
    enc = _dyn(dns_encode(name))
    return _sel("resolve(bytes,bytes)") + _word(0x40) + _word(0x40 + len(enc)) + enc + _dyn(data)


# Return decoders -------------------------------------------------------------------------------

def _dyn_at(ret: bytes, head: int) -> bytes:
    off = int.from_bytes(ret[head:head + 32], "big")
    n = int.from_bytes(ret[off:off + 32], "big")
    return ret[off + 32:off + 32 + n]


#: UniversalResolver errors that mean "no such record here", not "the read failed".
#: ResolverError (the resolver itself reverted) and gateway errors stay failures.
UNSET_ERRORS = {
    _sel("ResolverNotFound(bytes)"): "ResolverNotFound",
    _sel("ResolverNotContract(bytes,address)"): "ResolverNotContract",
    _sel("UnsupportedResolverProfile(bytes4)"): "UnsupportedResolverProfile",
}


class RpcError(Exception):
    def __init__(self, message: str, revert_data: Optional[bytes] = None):
        super().__init__(message)
        self.revert_data = revert_data

    @property
    def is_revert(self) -> bool:
        return self.revert_data is not None


def _revert_data(error: Dict[str, Any]) -> Optional[bytes]:
    """Revert bytes from a JSON-RPC error, or None when it is not a revert (rate limit, outage)."""
    data = error.get("data")
    if isinstance(data, dict):
        data = data.get("data") or data.get("result")
    msg = str(error.get("message", "")).lower()
    if isinstance(data, str) and data.startswith("0x"):
        return bytes.fromhex(data[2:])
    if error.get("code") == 3 or "execution reverted" in msg or "revert" in msg:
        return b""
    return None


class AsiReader:
    """Reader for verify_payee over a mainnet JSON-RPC URL."""

    def __init__(self, rpc_url: str, timeout: float = 10.0):
        self.rpc_url = rpc_url
        self.timeout = timeout

    def _rpc(self, method: str, params: list) -> Any:
        body = json.dumps({"jsonrpc": "2.0", "id": 1, "method": method, "params": params}).encode()
        req = urllib.request.Request(self.rpc_url, body, {"content-type": "application/json", "user-agent": "asi-payee"})
        with urllib.request.urlopen(req, timeout=self.timeout) as res:
            msg = json.loads(res.read())
        if "error" in msg:
            err = msg["error"]
            raise RpcError(f"{method}: {err.get('message', err)}", _revert_data(err))
        return msg["result"]

    def _call(self, to: str, data: bytes) -> bytes:
        ret = self._rpc("eth_call", [{"to": to, "data": "0x" + data.hex()}, "latest"])
        return bytes.fromhex(ret[2:])

    def _resolve(self, name: str, inner: bytes) -> Optional[bytes]:
        """Inner call's return data through the UniversalResolver, or None when unset."""
        try:
            ret = self._call(ASI_UNIVERSAL_RESOLVER, _resolve_call(name, inner))
        except RpcError as err:
            if err.revert_data and err.revert_data[:4] in UNSET_ERRORS:
                return None
            raise
        return _dyn_at(ret, 0)

    # Reader -------------------------------------------------------------------------------------

    def now(self) -> int:
        return int(self._rpc("eth_getBlockByNumber", ["latest", False])["timestamp"], 16)

    def text(self, name: str, key: str) -> Optional[str]:
        out = self._resolve(name, _text_call(namehash(name), key))
        if out is None:
            return None
        value = _dyn_at(out, 0).decode()
        return value or None

    def addr(self, name: str, coin_type: int) -> Optional[str]:
        """The record's raw bytes as hex, like viem; None when unset."""
        out = self._resolve(name, _addr_call(namehash(name), coin_type))
        if out is None:
            return None
        b = _dyn_at(out, 0)
        return None if not b.strip(b"\0") else "0x" + b.hex()

    def registry_owner(self, name: str) -> str:
        ret = self._call(ASI_REGISTRY, _sel("owner(bytes32)") + namehash(name))
        return "0x" + ret[12:32].hex()

    def wrapper_data(self, name: str) -> Dict[str, Union[str, int]]:
        ret = self._call(ASI_NAME_WRAPPER, _sel("getData(uint256)") + namehash(name))
        return {
            "owner": "0x" + ret[12:32].hex(),
            "fuses": int.from_bytes(ret[32:64], "big"),
            "expiry": int.from_bytes(ret[64:96], "big"),
        }

    def name_expires(self, label: str) -> int:
        ret = self._call(ASI_BASE_REGISTRAR, _sel("nameExpires(uint256)") + labelhash(label))
        return int.from_bytes(ret[:32], "big")

    def extended_resolver(self, name: str) -> Union[bool, str]:
        # The resolver ENSIP-10 would use: the nearest one on the name or an ancestor, up to
        # the second-level name.
        labels = name.split(".")
        resolver = "0x" + "0" * 40
        for i in range(len(labels) - 1):
            ret = self._call(ASI_REGISTRY, _sel("resolver(bytes32)") + namehash(".".join(labels[i:])))
            resolver = "0x" + ret[12:32].hex()
            if int(resolver, 16):
                break
        if not int(resolver, 16):
            return False
        try:
            ret = self._call(resolver, _sel("supportsInterface(bytes4)") + bytes.fromhex("9061b923") + bytes(28))
        except RpcError as err:
            if err.is_revert:
                return False
            raise
        return len(ret) >= 32 and int.from_bytes(ret[:32], "big") == 1
