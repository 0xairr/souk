// Shown the moment a link is tapped, while the server reads the chain for the next page. Without it a tap
// showed nothing until the whole page had rendered, which felt like the button hadn't worked.
export default function Loading() {
  return (
    <div className="wrap pg-loading" role="status" aria-label="Loading">
      <i className="sk sk-h" />
      <i className="sk sk-l" />
      <div className="sk-grid">
        <i className="sk" />
        <i className="sk" />
        <i className="sk" />
        <i className="sk" />
      </div>
    </div>
  );
}
