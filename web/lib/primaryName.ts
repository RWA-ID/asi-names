"use client";
import { useEffect, useState } from "react";
import { getAddress, isAddress, type Address } from "viem";
import { asi, publicClient } from "./asi";

const cache = new Map<string, Promise<string | null>>();

/** The wallet's .asi primary name if set, else its ENS primary name. Both are verified forward + reverse. */
function lookup(address: Address): Promise<string | null> {
  const hit = cache.get(address);
  if (hit) return hit;
  const found = (async () => (await asi.getName(address).catch(() => null)) ?? (await publicClient.getEnsName({ address })))();
  cache.set(address, found);
  found.catch(() => cache.delete(address)); // a failed read is not "no name": ask again next time
  return found;
}

export function usePrimaryName(address?: string | null): string | null {
  const [found, setFound] = useState<{ address: string; name: string | null } | null>(null);
  useEffect(() => {
    if (!address || !isAddress(address)) return;
    let live = true;
    lookup(getAddress(address)).then((name) => { if (live) setFound({ address, name }); }).catch(() => {});
    return () => { live = false; };
  }, [address]);
  return found && found.address === address ? found.name : null;
}
