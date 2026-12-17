const $ = (id) => document.getElementById(id);

// Open a name: accepts "names", "names.asi" or "names.asi.limo". The browser turns emoji into punycode.
$("open").addEventListener("submit", (e) => {
  e.preventDefault();
  const label = ($("name").value.trim() || "names").toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "").replace(/\.limo$/, "").replace(/\.asi$/, "");
  try {
    if (!label || /[\s@:?#\\%]/.test(label)) throw 0;
    const url = new URL(`https://${label}.asi.limo/`);
    if (!url.hostname.endsWith(".asi.limo")) throw 0;
    location.href = url.href;
  } catch {
    $("open-msg").textContent = "That is not a valid name. Try something like names.asi.";
  }
});

const ADDRESS = $("addr").textContent;

$("copy").addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(ADDRESS);
    $("copy").textContent = "Copied";
    setTimeout(() => ($("copy").textContent = "Copy address"), 2000);
  } catch {
    getSelection().selectAllChildren($("addr"));
    $("give-msg").textContent = "Copying was blocked. The address is selected: copy it by hand.";
  }
});

/** "0.01" -> wei, or null. Integer math only. */
function toWei(s) {
  const m = /^(\d{1,6})(?:\.(\d{1,18}))?$/.exec(s.trim().replace(",", "."));
  const wei = m ? BigInt(m[1]) * 10n ** 18n + BigInt((m[2] || "").padEnd(18, "0")) : 0n;
  return wei > 0n ? wei : null;
}

// Wallets may inject after this script runs.
const showWallet = () => { if (window.ethereum) $("give").hidden = false; };
showWallet();
addEventListener("ethereum#initialized", showWallet);
setTimeout(showWallet, 1000);

$("give").addEventListener("submit", async (e) => {
  e.preventDefault();
  const msg = $("give-msg"), button = e.target.querySelector("button"), eth = window.ethereum;
  const wei = toWei($("amount").value);
  if (!wei) return void (msg.textContent = "Enter an amount in ETH, such as 0.01.");
  button.disabled = true;
  try {
    const [from] = await eth.request({ method: "eth_requestAccounts" });
    if (Number(await eth.request({ method: "eth_chainId" })) !== 1) {
      await eth.request({ method: "wallet_switchEthereumChain", params: [{ chainId: "0x1" }] });
      if (Number(await eth.request({ method: "eth_chainId" })) !== 1) throw new Error("wrong network");
    }
    // chainId makes the wallet refuse if the network changes before signing.
    const hash = await eth.request({ method: "eth_sendTransaction", params: [{ from, to: ADDRESS, value: `0x${wei.toString(16)}`, chainId: "0x1" }] });
    msg.textContent = "Sent, thank you! ";
    if (/^0x[0-9a-f]{64}$/i.test(hash)) {
      const a = Object.assign(document.createElement("a"), { href: `https://etherscan.io/tx/${hash}`, target: "_blank", rel: "noopener", textContent: "Follow it on Etherscan" });
      msg.append(a);
    }
  } catch (err) {
    msg.textContent = err?.code === 4001 ? "Cancelled. Nothing was sent." : "Your wallet did not confirm the donation. Check its activity before trying again, and make sure it is on Ethereum mainnet.";
  } finally {
    button.disabled = false;
  }
});
