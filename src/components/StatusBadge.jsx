const LABELS = {
  present: "Present",
  flagged: "Flagged",
  rejected: "Rejected",
};

export default function StatusBadge({ status }) {
  return <span className={`status-badge ${status}`}>{LABELS[status] || status}</span>;
}
