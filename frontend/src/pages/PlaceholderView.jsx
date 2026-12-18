import React from "react";
import { EmptyState } from "../components/StateViews";
import { PageHeader } from "../components/ui";
import { useProjects } from "../context/ProjectContext";

/**
 * What each not-yet-filled view says before the first analysis. These views
 * are read-only: they fill in automatically from the pipeline.
 */
export const VIEW_COPY = {
  overview: {
    title: "Overview",
    description: "Your startup at a glance, key takeaways and run stats.",
  },
  market: { title: "Market", description: "Size signals, trends and demand evidence, with sources." },
  competitors: { title: "Competitors", description: "Who else solves this, what they charge and how they position." },
  customers: { title: "Customer Insights", description: "Real pain points in customers' own words." },
  opportunities: { title: "Opportunities", description: "Gaps worth exploring, each tied to evidence." },
  risks: { title: "Risks", description: "A devil's advocate view and what we could not verify." },
  reviews: { title: "Review", description: "Keep, edit, drop or challenge each finding before anything is final." },
  report: { title: "Report", description: "Built only from the findings you approved. Unlocks after review." },
  history: { title: "History", description: "Every analysis for this project. Rename, compare, restore." },
};

export function PlaceholderView({ view, onStart }) {
  const { currentProject, readOnly } = useProjects();
  const copy = VIEW_COPY[view] || { title: view, description: "" };
  return (
    <div className="mx-auto w-full max-w-[820px] space-y-6">
      <PageHeader title={copy.title} description={copy.description} />
      <EmptyState
        title="Fills in automatically"
        description={
          currentProject
            ? `Run an analysis for “${currentProject.name}” and this section appears here on its own.`
            : "Create a project and run your first analysis."
        }
        action={
          !readOnly && onStart ? (
            <button type="button" className="btn btn-primary btn-sm" onClick={onStart}>
              Start in Chat
            </button>
          ) : null
        }
      />
    </div>
  );
}
