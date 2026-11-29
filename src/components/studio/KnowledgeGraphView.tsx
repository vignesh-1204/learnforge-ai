"use client";

import React, { useMemo, useState } from "react";
import { Background, Controls, MiniMap, ReactFlow, type Edge, type Node } from "@xyflow/react";
import "@xyflow/react/dist/style.css";

export interface ConceptNodeRecord {
  id: string;
  label: string;
  summary: string;
  masteryPct: number;
  isWeak: boolean;
  dependsOnJson: string[];
}

export function KnowledgeGraphView({
  concepts,
  onLaunchTutor,
  onLaunchNotes,
}: {
  concepts: ConceptNodeRecord[];
  onLaunchTutor: (topic: string) => void;
  onLaunchNotes: (topic: string) => void;
}) {
  const [selected, setSelected] = useState<ConceptNodeRecord | null>(concepts[0] ?? null);

  const { nodes, edges } = useMemo(() => {
    const flowNodes: Node[] = concepts.map((c, idx) => {
      const col = idx % 3;
      const row = Math.floor(idx / 3);
      return {
        id: c.id,
        position: { x: 40 + col * 240, y: 40 + row * 140 },
        data: {
          label: `${c.label} (${Math.round(c.masteryPct)}%)`,
        },
        style: {
          borderRadius: 12,
          padding: 10,
          fontSize: 12,
          fontWeight: 600,
          width: 190,
          border: c.isWeak ? "2px solid #D97706" : "2px solid #059669",
          background: c.isWeak ? "#FFFBEB" : "#ECFDF5",
          color: "#0F172A",
        },
      };
    });

    const flowEdges: Edge[] = [];
    for (const c of concepts) {
      for (const depId of c.dependsOnJson ?? []) {
        if (concepts.some((x) => x.id === depId)) {
          flowEdges.push({
            id: `${depId}->${c.id}`,
            source: depId,
            target: c.id,
            animated: c.isWeak,
          });
        }
      }
    }
    return { nodes: flowNodes, edges: flowEdges };
  }, [concepts]);

  if (concepts.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-[var(--border-subtle)] bg-[var(--bg-surface)] p-8 text-center text-sm text-[var(--text-muted)]">
        Upload or ingest at least one source document to automatically map its concept dependency
        graph.
      </div>
    );
  }

  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <div className="h-[440px] rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] overflow-hidden lg:col-span-2">
        <ReactFlow
          nodes={nodes}
          edges={edges}
          fitView
          onNodeClick={(_evt, node) => {
            const match = concepts.find((c) => c.id === node.id);
            if (match) setSelected(match);
          }}
        >
          <Background />
          <Controls />
          <MiniMap />
        </ReactFlow>
      </div>

      <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 space-y-4">
        {selected ? (
          <>
            <div className="flex items-center justify-between">
              <span
                className={`rounded-md px-2 py-0.5 text-xs font-semibold ${
                  selected.isWeak
                    ? "bg-[var(--amber-soft)] text-[var(--amber)]"
                    : "bg-[var(--emerald-soft)] text-[var(--emerald)]"
                }`}
              >
                {selected.isWeak ? "Weak Topic Priority" : "Mastered"}
              </span>
              <span className="font-mono-code text-xs font-semibold">
                {Math.round(selected.masteryPct)}% mastery
              </span>
            </div>
            <h3 className="text-lg font-bold text-[var(--text-ink)]">{selected.label}</h3>
            <p className="text-sm leading-relaxed text-[var(--text-muted)]">{selected.summary}</p>
            <div className="space-y-2 pt-2">
              <button
                type="button"
                onClick={() => onLaunchTutor(selected.label)}
                className="w-full rounded-xl bg-[var(--accent)] px-4 py-2 text-sm font-semibold text-white hover:bg-[var(--accent-hover)]"
              >
                Practice with Nova Tutor
              </button>
              <button
                type="button"
                onClick={() => onLaunchNotes(selected.label)}
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-4 py-2 text-sm font-semibold text-[var(--text-ink)]"
              >
                Generate Focused Study Notes
              </button>
            </div>
          </>
        ) : (
          <p className="text-sm text-[var(--text-muted)]">Select any concept node to inspect actions.</p>
        )}
      </div>
    </div>
  );
}
