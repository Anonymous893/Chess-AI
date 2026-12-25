export interface Level {
  name: string;
  description: string;
  maxDepth: number;
  maxTimeMs: number;
  randomness?: number;
}

export const LEVELS: Level[] = [
  { name: 'Beginner', description: 'Sees one move ahead and often slips up', maxDepth: 1, maxTimeMs: 1000, randomness: 120 },
  { name: 'Casual', description: 'Looks two moves ahead, with small mistakes', maxDepth: 2, maxTimeMs: 1000, randomness: 50 },
  { name: 'Club', description: 'Looks four moves ahead', maxDepth: 4, maxTimeMs: 2000 },
  { name: 'Strong', description: 'Looks up to seven moves ahead', maxDepth: 7, maxTimeMs: 2000 },
  { name: 'Master', description: 'Thinks as deeply as it can for three seconds', maxDepth: 60, maxTimeMs: 3000 },
];
