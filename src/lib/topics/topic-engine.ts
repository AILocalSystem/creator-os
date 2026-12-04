export interface TopicInput {
  interactionId: string;
  topic: string;
}

export interface TopicGroup {
  label: string;
  interactionIds: string[];
}

// Abstraction (spec §11 of the re-alignment): the rest of the app consumes
// TopicGroup[] and doesn't care how grouping happened. Phase 4 ships
// KeywordTopicEngine only; an EmbeddingTopicEngine can be swapped in later
// (TopicCluster.clusteringMethod/modelVersion already reserve the fields for it)
// without touching src/lib/topics/generate-opportunities.ts.
export interface TopicAnalysisEngine {
  readonly method: string;
  group(items: TopicInput[]): TopicGroup[];
}
