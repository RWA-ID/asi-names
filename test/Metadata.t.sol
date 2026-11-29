// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Test} from "forge-std/Test.sol";
import {ASIMetadataService, INameWrapperNames} from "../contracts/asi/ASIMetadataService.sol";

contract FakeWrapper is INameWrapperNames {
    mapping(bytes32 => bytes) public n;
    function set(bytes32 node, bytes memory dns) external { n[node] = dns; }
    function names(bytes32 node) external view returns (bytes memory) { return n[node]; }
}

contract MetadataTest is Test {
    ASIMetadataService m;
    FakeWrapper w;

    function setUp() public {
        w = new FakeWrapper();
        m = new ASIMetadataService(w);
    }

    function test_jsonIsValidAndComplete() public view {
        string memory j = m.json("x402fi.asi");
        assertEq(vm.parseJsonString(j, ".name"), "x402fi.asi");
        assertEq(vm.parseJsonUint(j, ".attributes[0].value"), 6);
        assertTrue(vm.parseJsonUint(j, ".attributes[0].value") == 6);
        string memory img = vm.parseJsonString(j, ".image");
        assertEq(_prefix(img, 26), "data:image/svg+xml;base64,");
    }

    function test_uriReadsNameFromWrapper() public {
        bytes32 node = keccak256("x");
        w.set(node, hex"067834303266690361736900"); // \x06x402fi\x03asi\x00
        string memory u = m.uri(uint256(node));
        assertEq(_prefix(u, 29), "data:application/json;base64,");
    }

    function test_svgMatchesDesignTokens() public view {
        string memory s = m.svg("x402fi.asi");
        assertTrue(_has(s, 'fill="#0b0908"'));
        assertTrue(_has(s, '<rect x="28" y="264" width="48" height="4" fill="#ff6a1f"'));
        assertTrue(_has(s, 'd="M284 29 H331 V76"'));
        assertTrue(_has(s, 'font-size="40"'));
        assertTrue(_has(s, ">x402fi.asi</text>"));
    }

    function test_xmlAndJsonEscaping() public view {
        string memory s = m.svg('a<b&"c.asi');
        assertTrue(_has(s, ">a&lt;b&amp;&quot;c.asi</text>"));
        string memory j = m.json('a"b.asi');
        assertEq(vm.parseJsonString(j, ".name"), 'a"b.asi');
    }

    function test_widthBasedSizing() public view {
        assertTrue(_has(m.svg("x402fi.asi"), 'font-size="40"'));
        assertTrue(_has(m.svg("aaaaaaaaa.asi"), 'font-size="40"')); // 13 narrow-ish chars fit
        assertTrue(_has(m.svg("mmmmmmmmm.asi"), 'font-size="28"')); // 13 wide chars do not
        assertTrue(_has(m.svg("superintelligence.asi"), ">superintelligence.asi</text>")); // fits at 28
        assertTrue(_has(m.svg("superintelligence.asi"), 'font-size="28"'));
    }

    function test_truncationKeepsSuffix() public view {
        string memory t = m.svg("texasinstrumentslabsglobal.asi");
        assertTrue(_has(t, unicode"….asi</text>"));
        assertTrue(_has(t, ">texasinstruments"));
    }

    function test_unicodeTruncationKeepsWholeCharacters() public view {
        string memory t = m.svg(unicode"🤖🤖🤖🤖🤖🤖🤖🤖🤖🤖🤖🤖🤖🤖🤖🤖🤖🤖🤖🤖.asi");
        assertTrue(_has(t, unicode"🤖….asi</text>"));
    }

    function test_writePreviews() public {
        vm.writeFile("out/preview-x402fi.svg", m.svg("x402fi.asi"));
        vm.writeFile("out/preview-x402id.svg", m.svg("x402id.asi"));
        vm.writeFile("out/preview-a.svg", m.svg("a.asi"));
        vm.writeFile("out/preview-long.svg", m.svg("superintelligence.asi"));
        vm.writeFile("out/preview-trunc.svg", m.svg("texasinstrumentslabsglobal.asi"));
        vm.writeFile("out/preview-wide.svg", m.svg("mmmmmmmmm.asi"));
        vm.writeFile("out/preview-wide28.svg", m.svg("wwwwwwwwwwwwww.asi"));
        vm.writeFile("out/preview-emoji.svg", m.svg(unicode"🤖🤖🤖🤖🤖🤖🤖🤖🤖🤖🤖🤖🤖🤖🤖🤖🤖🤖🤖🤖.asi"));
    }

    function _has(string memory h, string memory n) internal pure returns (bool) {
        bytes memory a = bytes(h); bytes memory b = bytes(n);
        if (b.length > a.length) return false;
        for (uint256 i; i <= a.length - b.length; ++i) {
            bool ok = true;
            for (uint256 j; j < b.length; ++j) if (a[i + j] != b[j]) { ok = false; break; }
            if (ok) return true;
        }
        return false;
    }

    function _prefix(string memory s, uint256 n) internal pure returns (string memory) {
        bytes memory b = bytes(s); bytes memory o = new bytes(n);
        for (uint256 i; i < n; ++i) o[i] = b[i];
        return string(o);
    }
}
