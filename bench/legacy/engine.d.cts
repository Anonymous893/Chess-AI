declare const legacy: {
  pick(fen: string, depth: number): {
    move: { from: number; to: number; promotion?: string } | null;
    nodes: number;
  };
};
export = legacy;
