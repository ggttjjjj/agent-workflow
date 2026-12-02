export type DiscussionEntry = {
    id: string;
    kind: 'agenda' | 'selection' | 'speech' | 'summary' | 'disagreement' | 'ruling' | 'verdict';
    speakerId: string;
    pass: number;
    stage: 'design' | 'review';
    topic?: string;
    round?: number;
    text?: string;
    topics?: string[];
    speakerIds?: string[];
};

export type AnalysisConversation = {
    request?: string;
    questions: {id: string; agentId?: string; question: string; answer?: string}[];
    discussion: DiscussionEntry[];
};
