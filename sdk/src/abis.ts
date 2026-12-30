import { parseAbi } from "viem";

export const universalResolverAbi = parseAbi([
  "function resolve(bytes name, bytes data) view returns (bytes result, address resolver)",
  "function reverse(bytes lookupAddress, uint256 coinType) view returns (string primary, address resolver, address reverseResolver)",
  "function findResolver(bytes name) view returns (address resolver, bytes32 node, uint256 offset)",
  "error ResolverNotFound(bytes name)",
  "error ResolverNotContract(bytes name, address resolver)",
  "error UnsupportedResolverProfile(bytes4 selector)",
  "error ResolverError(bytes errorData)",
  "error ReverseAddressMismatch(string primary, bytes primaryAddress)",
  "error HttpError(uint16 status, string message)",
]);

export const resolverAbi = parseAbi([
  "function addr(bytes32 node) view returns (address)",
  "function addr(bytes32 node, uint256 coinType) view returns (bytes)",
  "function text(bytes32 node, string key) view returns (string)",
  "function contenthash(bytes32 node) view returns (bytes)",
  "function setAddr(bytes32 node, uint256 coinType, bytes a)",
  "function setText(bytes32 node, string key, string value)",
  "function setContenthash(bytes32 node, bytes hash)",
  "function multicall(bytes[] data) returns (bytes[] results)",
]);

const registration =
  "(string label, address owner, uint256 duration, bytes32 secret, address resolver, bytes[] data, uint8 reverseRecord, bytes32 referrer)";

export const controllerAbi = parseAbi([
  "function available(string label) view returns (bool)",
  "function valid(string label) pure returns (bool)",
  "function rentPrice(string label, uint256 duration) view returns ((uint256 base, uint256 premium) price)",
  "function rentPriceInToken(string label, uint256 duration, address token) view returns (uint256 baseAmount, uint256 premiumAmount)",
  `function makeCommitment(${registration} registration) pure returns (bytes32)`,
  "function commit(bytes32 commitment)",
  `function register(${registration} registration) payable`,
  `function registerWithToken(${registration} registration, address token)`,
  "function commitments(bytes32) view returns (uint256)",
  "function minCommitmentAge() view returns (uint256)",
  "function maxCommitmentAge() view returns (uint256)",
]);

const registerArgs =
  "(string label, address wrappedOwner, uint256 duration, bytes32 userSecret, address resolver, bytes[] data, uint16 ownerControlledFuses, bytes32 referrer)";

export const wrappedRegistrarAbi = parseAbi([
  `function makeCommitment(${registerArgs} a) view returns (bytes32)`,
  `function register(${registerArgs} a) payable returns (uint256 expires)`,
  `function registerWithToken(${registerArgs} a, address token) returns (uint256 expires)`,
  "function renew(string label, uint256 duration) payable returns (uint256 expires)",
  "function renewWithToken(string label, uint256 duration, address token) returns (uint256 expires)",
  "function sync(string label) returns (uint256 expires)",
]);

export const baseRegistrarAbi = parseAbi([
  "function nameExpires(uint256 id) view returns (uint256)",
  "function ownerOf(uint256 id) view returns (address)",
  "function available(uint256 id) view returns (bool)",
  "function getApproved(uint256 id) view returns (address)",
  "function isApprovedForAll(address owner, address operator) view returns (bool)",
  "function approve(address to, uint256 id)",
]);

export const nameWrapperAbi = parseAbi([
  "function getData(uint256 id) view returns (address owner, uint32 fuses, uint64 expiry)",
  "function wrapETH2LD(string label, address wrappedOwner, uint16 ownerControlledFuses, address resolver) returns (uint64 expiry)",
  "function uri(uint256 id) view returns (string)",
]);

export const registryAbi = parseAbi([
  "function owner(bytes32 node) view returns (address)",
  "function resolver(bytes32 node) view returns (address)",
]);

export const reverseAbi = parseAbi(["function setName(string name)"]);

export const erc20Abi = parseAbi([
  "function approve(address spender, uint256 amount) returns (bool)",
  "function allowance(address owner, address spender) view returns (uint256)",
  "function balanceOf(address owner) view returns (uint256)",
]);

export const erc1155ReceiverAbi = parseAbi([
  "function onERC1155Received(address operator, address from, uint256 id, uint256 value, bytes data) returns (bytes4)",
]);
