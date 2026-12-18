import React from "react";
import { render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { cleanSourceText, SourceDrawer } from "../components/Evidence";
import { ProjectContext } from "../context/ProjectContext";
import { RunContext } from "../context/RunContext";
import * as apiClient from "../api/client";

vi.mock("../api/client", async () => {
  const actual = await vi.importActual("../api/client");
  return { ...actual, getRunSource: vi.fn() };
});

const RUN_MARKDOWN = `# India Tokenization Market to 2032
## Overview
The India Tokenization Market is expected to reach 294.18 USD Million by 2032.

## India Tokenization Market Data Coverage Insights
|  |  |
| --- | --- |
| Study Period | 2024-2032 |
| Market Value in 2024 | **90.19 USD Million** |
| Market Segments Covered | Offering,Organization Size,Deployment,End User |
| Hidden Row | [...] |

no-access
Unlock Premium
Related industry reports
Some unrelated report title

Contact Us
Help Center
[Support](https://support.example/help)`;

describe("source cleanup", () => {
  it("turns markdown tables into readable lines and drops junk", () => {
    const out = cleanSourceText(RUN_MARKDOWN);
    expect(out).toContain("Study Period: 2024-2032");
    expect(out).toContain("Market Value in 2024: 90.19 USD Million");
    expect(out).toContain("Offering, Organization Size, Deployment, End User");
    expect(out).not.toMatch(/[|*#]/);
    expect(out).not.toContain("no-access");
    expect(out).not.toContain("Unlock Premium");
    expect(out).not.toContain("Some unrelated report title");
  });

  it("renders clean paragraphs, links support/contact lines and markdown links", async () => {
    apiClient.getRunSource.mockResolvedValue({
      ref: 19,
      kind: "web",
      url: "https://www.databridgemarketresearch.com/nucleus/india-tokenization-market",
      title: "India Tokenization Market",
      fetched: true,
      text: RUN_MARKDOWN,
    });
    render(
      <ProjectContext.Provider value={{ currentProject: { name: "Acme" } }}>
        <RunContext.Provider value={{ run: { findings: [], plan: {} } }}>
          <SourceDrawer runId={1} refNo={19} onClose={() => {}} />
        </RunContext.Provider>
      </ProjectContext.Provider>,
    );
    const drawer = await screen.findByRole("dialog", { name: "Source 19" });
    await waitFor(() => expect(within(drawer).getByText("Study Period: 2024-2032")).toBeInTheDocument());
    expect(drawer.textContent).not.toMatch(/[|*#]/);
    expect(within(drawer).getByRole("link", { name: "Contact Us" })).toHaveAttribute(
      "href",
      "https://www.databridgemarketresearch.com/nucleus/india-tokenization-market",
    );
    expect(within(drawer).getByRole("link", { name: "Help Center" })).toHaveAttribute(
      "href",
      "https://www.databridgemarketresearch.com/nucleus/india-tokenization-market",
    );
    expect(within(drawer).getByRole("link", { name: "Support" })).toHaveAttribute("href", "https://support.example/help");
  });
});
