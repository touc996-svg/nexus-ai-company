# Intelligence Reports

Managers can open Intelligence Reports in the Command Center, filter completed or awaiting-approval missions, review findings, and download editable Word (.docx), static printable HTML, or plain text. Open the HTML locally and use your browser's Print > Save as PDF if a PDF is needed.

The system exports the persisted mission artifact rather than invoking an LLM again. Drafts are marked as requiring approval; approved exports reflect the actual recorded mission state. All contain the mission objective, findings, uncertainty and limitations as recorded at generation, source identifiers, and evidence/approval/export timestamps. New missions snapshot cited source titles at generation; older missions resolve current names where available and explicitly disclose missing historical titles. A citation ID does not prove every claim; manager approval is not independent fact verification.

Export requests enforce authenticated manager membership and tenant scope for the exact mission ID. Queued, failed and cancelled missions cannot be exported. Download events are audited. HTML has escaped text and a restrictive CSP; Word packages have no scripts or external relationships. Files downloaded to a device are no longer under Nexus access controls. Handle sensitive exports according to your organization's data policy. No external service, AI tokens, or paid APIs are needed to export.

The report list is bounded to the existing recent mission overview; it is not an archival search of all historical reports. PDF uses browser print rather than rendering a native PDF on the server.
