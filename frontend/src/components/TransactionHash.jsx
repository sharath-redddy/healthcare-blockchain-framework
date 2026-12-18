import { explorerLink } from '../services/testNetworks';

export default function TransactionHash({ item, children }) {
  const url = explorerLink(item.txHash, item.explorerUrl);
  return url ? (
    <a href={url} target="_blank" rel="noopener noreferrer" title="View verified transaction on Arbitrum Sepolia">
      {children} ↗
    </a>
  ) : children;
}
