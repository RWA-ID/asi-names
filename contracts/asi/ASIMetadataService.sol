// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Base64} from "@openzeppelin/contracts/utils/Base64.sol";
import {Strings} from "@openzeppelin/contracts/utils/Strings.sol";
import {IMetadataService} from "../ens/wrapper/IMetadataService.sol";
import {NameCoder} from "../ens/utils/NameCoder.sol";
import {StringUtils} from "../ens/utils/StringUtils.sol";

interface INameWrapperNames {
    function names(bytes32 node) external view returns (bytes memory);
}

/// @title ASIMetadataService
/// @notice Fully onchain ERC-1155 metadata for wrapped .asi names: JSON + SVG card generated
///         from the name itself. Design: handoff "2e — Ember, glowing rule" (360x360, #0b0908,
///         #ff6a1f glowing rule, name in #f5f1ec at the bottom left, L-bracket top right).
///         Set on the NameWrapper by the Safe via `setMetadataService`.
contract ASIMetadataService is IMetadataService {
    using StringUtils for string;

    INameWrapperNames public immutable wrapper;

    /// @dev Name size rule (handoff: "measure the rendered text width"): 40px if the name fits the
    ///      304px content width, else 28px, else truncated at 28px as "<label>….asi".
    ///      Widths are advance widths of Helvetica Neue 600 in 1/1000 em, measured in Chrome;
    ///      a-z stored /4 (rounded up), digits 556, "-" 407, "." 278, anything else 1000 (1 em).
    bytes internal constant AZ = hex"909990999054999541469041e3959999996287589582cc878282";
    uint256 internal constant CONTENT_W = 304;
    uint256 internal constant ELLIPSIS = 1000;

    constructor(INameWrapperNames _wrapper) {
        wrapper = _wrapper;
    }

    function uri(uint256 tokenId) external view returns (string memory) {
        bytes memory dns = wrapper.names(bytes32(tokenId));
        string memory name = dns.length > 1 ? NameCoder.decode(dns) : "unknown.asi";
        return string.concat(
            "data:application/json;base64,",
            Base64.encode(bytes(json(name)))
        );
    }

    function json(string memory name) public pure returns (string memory) {
        string memory jsonName = _escapeJson(name);
        return string.concat(
            '{"name":"', jsonName,
            '","description":"', jsonName, ', an .asi name on Ethereum.",',
            '"image":"data:image/svg+xml;base64,', Base64.encode(bytes(svg(name))), '",',
            '"attributes":[{"trait_type":"Length","display_type":"number","value":',
            Strings.toString(_labelLength(name)), "}]}"
        );
    }

    function svg(string memory name) public pure returns (string memory) {
        (string memory size, string memory spacing, string memory shown) = _layout(name);
        return string.concat(
            '<svg xmlns="http://www.w3.org/2000/svg" width="360" height="360" viewBox="0 0 360 360">',
            "<defs>",
            '<filter id="r" x="-50%" y="-500%" width="200%" height="1100%">',
            '<feGaussianBlur stdDeviation="7" result="b"/><feFlood flood-color="#ff6a1f" flood-opacity="0.75"/>',
            '<feComposite in2="b" operator="in" result="g"/><feMerge><feMergeNode in="g"/><feMergeNode in="SourceGraphic"/></feMerge></filter>',
            '<filter id="t" x="-20%" y="-60%" width="140%" height="220%">',
            '<feGaussianBlur in="SourceAlpha" stdDeviation="8" result="b"/><feFlood flood-color="#ffdcc8" flood-opacity="0.25"/>',
            '<feComposite in2="b" operator="in" result="g"/><feMerge><feMergeNode in="g"/><feMergeNode in="SourceGraphic"/></feMerge></filter>',
            "</defs>",
            '<rect width="360" height="360" fill="#0b0908"/>',
            '<rect x="28" y="264" width="48" height="4" fill="#ff6a1f" filter="url(#r)"/>',
            '<path d="M284 29 H331 V76" fill="none" stroke="#8a8378" stroke-width="2"/>',
            '<text x="28" y="321" fill="#f5f1ec" font-family="\'Helvetica Neue\', Helvetica, Arial, sans-serif" font-size="',
            size, '" font-weight="600" letter-spacing="', spacing, '" filter="url(#t)">',
            _escapeXml(shown),
            "</text></svg>"
        );
    }

    // ---------------------------------------------------------------- layout

    function _layout(string memory name)
        internal
        pure
        returns (string memory size, string memory spacing, string memory shown)
    {
        if (_fits(_width(bytes(name)), name.strlen(), 40)) return ("40", "-1", name);
        if (_fits(_width(bytes(name)), name.strlen(), 28)) return ("28", "-0.7", name);
        // Truncate the part before ".asi", keeping the suffix visible.
        bytes memory b = bytes(name);
        uint256 cut = b.length >= 4 ? b.length - 4 : b.length; // start of ".asi"
        bytes memory suffix = new bytes(b.length - cut);
        for (uint256 j; j < suffix.length; ++j) suffix[j] = b[cut + j];
        uint256 fixedW = ELLIPSIS + _width(suffix);
        uint256 fixedChars = 1 + suffix.length;
        uint256 i;
        uint256 w;
        uint256 chars;
        while (i < cut) {
            (uint256 cw, uint256 step) = _charWidth(b, i);
            if (!_fits(w + cw + fixedW, chars + 1 + fixedChars, 28)) break;
            w += cw;
            i += step;
            ++chars;
        }
        bytes memory head = new bytes(i);
        for (uint256 j; j < i; ++j) head[j] = b[j];
        return ("28", "-0.7", string.concat(string(head), unicode"…", string(suffix)));
    }

    /// @dev Rendered width (1/1000 em * chars) fits 304px at `px`, with -0.025em letter-spacing.
    function _fits(uint256 milliEm, uint256 chars, uint256 px) internal pure returns (bool) {
        uint256 spacing = chars > 1 ? (chars - 1) * 25 : 0; // 0.025em = 25 milli-em per gap
        if (spacing >= milliEm) return true;
        return (milliEm - spacing) * px <= CONTENT_W * 1000;
    }

    function _width(bytes memory b) internal pure returns (uint256 w) {
        uint256 i;
        while (i < b.length) {
            (uint256 cw, uint256 step) = _charWidth(b, i);
            w += cw;
            i += step;
        }
    }

    function _charWidth(bytes memory b, uint256 i) internal pure returns (uint256 w, uint256 step) {
        uint8 c = uint8(b[i]);
        if (c >= 0x61 && c <= 0x7a) return (uint256(uint8(AZ[c - 0x61])) * 4, 1);
        if (c >= 0x30 && c <= 0x39) return (556, 1);
        if (c == 0x2d) return (407, 1);
        if (c == 0x2e) return (278, 1);
        if (c < 0x80) return (1000, 1);
        step = c < 0xE0 ? 2 : c < 0xF0 ? 3 : 4;
        if (i + step > b.length) step = b.length - i;
        return (1000, step);
    }

    // ---------------------------------------------------------------- helpers

    /// @dev Character length of the first label (what the price tier counts).
    function _labelLength(string memory name) internal pure returns (uint256) {
        bytes memory b = bytes(name);
        uint256 i;
        while (i < b.length && b[i] != ".") ++i;
        bytes memory label = new bytes(i);
        for (uint256 j; j < i; ++j) label[j] = b[j];
        return string(label).strlen();
    }

    function _escapeXml(string memory s) internal pure returns (string memory) {
        bytes memory b = bytes(s);
        bytes memory out;
        for (uint256 i; i < b.length; ++i) {
            bytes1 c = b[i];
            if (c == "<") out = bytes.concat(out, "&lt;");
            else if (c == ">") out = bytes.concat(out, "&gt;");
            else if (c == "&") out = bytes.concat(out, "&amp;");
            else if (c == '"') out = bytes.concat(out, "&quot;");
            else if (c == "'") out = bytes.concat(out, "&apos;");
            else out = bytes.concat(out, c);
        }
        return string(out);
    }

    function _escapeJson(string memory s) internal pure returns (string memory) {
        bytes memory b = bytes(s);
        bytes memory out;
        for (uint256 i; i < b.length; ++i) {
            bytes1 c = b[i];
            if (c == '"' || c == "\\") out = bytes.concat(out, "\\", c);
            else if (uint8(c) < 0x20) out = bytes.concat(out, " ");
            else out = bytes.concat(out, c);
        }
        return string(out);
    }
}
