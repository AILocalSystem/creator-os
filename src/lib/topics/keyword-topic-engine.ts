import type { TopicAnalysisEngine, TopicGroup, TopicInput } from "@/lib/topics/topic-engine";

// Exported so other topic-adjacent aggregations (e.g. the audience demand
// engine) can key off the same normalized topic string instead of
// duplicating this rule.
export function normalize(topic: string): string {
  return topic.trim().toLowerCase().replace(/\s+/g, " ");
}

// Groups by the AI's own per-comment `topic` string (already a short,
// consistent label from the model) after normalization. This is the
// documented Phase 4 stand-in for semantic clustering — no embeddings.
export class KeywordTopicEngine implements TopicAnalysisEngine {
  readonly method = "keyword";

  group(items: TopicInput[]): TopicGroup[] {
    const groups = new Map<string, TopicGroup>();
    for (const item of items) {
      const key = normalize(item.topic);
      if (!key) continue;
      if (!groups.has(key)) groups.set(key, { label: item.topic.trim(), interactionIds: [] });
      groups.get(key)!.interactionIds.push(item.interactionId);
    }
    return [...groups.values()];
  }
}
