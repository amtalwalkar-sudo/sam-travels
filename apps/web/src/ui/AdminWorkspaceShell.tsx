import { useState, type ReactNode } from "react";
import "./AdminWorkspaceShell.css";

export type AdminSectionContribution = Readonly<{
  id: string;
  label: string;
  summary?: string;
  content: ReactNode;
}>;

export type AdminWorkspaceShellProps = Readonly<{
  sections: readonly AdminSectionContribution[];
  initialExpandedSection?: string | null;
}>;

/** Replaceable Admin-only navigation and layout; it knows nothing about business services or records. */
export function AdminWorkspaceShell({
  sections,
  initialExpandedSection = "finance",
}: AdminWorkspaceShellProps) {
  const [expandedSection, setExpandedSection] = useState<string | null>(initialExpandedSection);

  return <section className="admin-replacement-shell" aria-label="Business workspace">
    <header className="admin-replacement-header">
      <div>
        <p className="admin-replacement-eyebrow">BUSINESS MANAGEMENT</p>
        <h2>Business</h2>
        <p className="admin-replacement-description">Business-wide records and corrections belong to the business, not a person. Vehicle records belong to the Vehicle; driving records belong to the Driver.</p>
      </div>
      <span className="admin-replacement-local">LOCAL RECORDS</span>
    </header>
    <nav className="admin-replacement-sections" aria-label="Business sections">
      {sections.map(section => {
        const expanded = expandedSection === section.id;
        const triggerId = `admin-section-trigger-${section.id}`;
        const panelId = `admin-section-panel-${section.id}`;
        const summaryId = `admin-section-summary-${section.id}`;
        return <section className={expanded ? "admin-replacement-section is-expanded" : "admin-replacement-section"} key={section.id}>
          <h3 className="admin-replacement-section-heading">
            <button id={triggerId} className="admin-replacement-section-trigger" type="button"
              aria-label={section.label} aria-describedby={section.summary ? summaryId : undefined}
              aria-expanded={expanded} aria-controls={panelId}
              onClick={() => setExpandedSection(current => current === section.id ? null : section.id)}>
              <span className="admin-replacement-section-label">{section.label}</span>
              <span className="admin-replacement-section-trailing">
                {section.summary ? <span id={summaryId} className="admin-replacement-summary">{section.summary}</span> : null}
                <span className="admin-replacement-chevron" aria-hidden="true">{expanded ? "−" : "+"}</span>
              </span>
            </button>
          </h3>
          <div id={panelId} className="admin-replacement-section-content" hidden={!expanded}
            role="region" aria-labelledby={triggerId}>
            {expanded ? section.content : null}
          </div>
        </section>;
      })}
    </nav>
  </section>;
}
