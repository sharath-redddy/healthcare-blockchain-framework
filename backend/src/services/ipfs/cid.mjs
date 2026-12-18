import { CID } from 'multiformats/cid';
import { base58btc } from 'multiformats/bases/base58';

// UnixFS files use dag-pb or raw blocks. Accept canonical CIDv0 and
// CIDv1 base32/base58btc with a full SHA-256 digest.
export function isValidCid(value) {
  if (typeof value !== 'string' || value.length > 100) return false;
  try {
    const cid = CID.parse(value);
    const canonical = cid.toString(value.startsWith('z') ? base58btc : undefined);
    return canonical === value && [0x70, 0x55].includes(cid.code) &&
      cid.multihash.code === 0x12 && cid.multihash.size === 32;
  } catch { return false; }
}
