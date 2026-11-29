import React from "react";

export default function AddonFilePreview({ revision }) {
  if (!revision) return null;

  if (revision.previewError) {
    return (
      <p className="odoo-warning">
        {revision.previewError}
      </p>
    );
  }

  if (typeof revision.changeCount !== "number") {
    return <p>Check the revision again to load its changed files.</p>;
  }

  const files = Array.isArray(revision.changes)
    ? revision.changes
    : [];

  return (
    <section>
      <h4>Changed files · {revision.changeCount}</h4>

      {revision.changeCount === 0 && (
        <p>No file changes between these commits.</p>
      )}

      {files.length > 0 && (
        <div style={{ maxHeight: 260, overflow: "auto" }}>
          <table className="orb-table" style={{ fontSize: 11 }}>
            <thead>
              <tr><th>Change</th><th>File</th></tr>
            </thead>
            <tbody>
              {files.map((file, index) => (
                <tr key={index} style={{ cursor: "default" }}>
                  <td style={{ padding: "6px" }}>
                    {file.status}
                  </td>
                  <td style={{
                    padding: "6px",
                    whiteSpace: "normal",
                    overflowWrap: "anywhere"
                  }}>
                    <code>{file.path}</code>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {revision.changesTruncated && (
        <p className="odoo-warning">
          Showing {files.length} of {revision.changeCount} changed files.
        </p>
      )}

      <p className="odoo-muted">
        Recorded commit → checked branch commit. Local edits are excluded.
        Renamed files appear as a deletion and an addition.
      </p>
    </section>
  );
}