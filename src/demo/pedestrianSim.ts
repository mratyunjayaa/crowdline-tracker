import type { BBox, LineOrientation, TrackDetection } from '../counter/lineCounter';

export type DemoScenario = 'corridor' | 'busy_doorway' | 'stress_test';
export type AgentBehavior = 'entry' | 'exit' | 'loiterer';

export interface SimAgent {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  width: number;
  height: number;
  confidence: number;
  stridePhase: number;
  coatColor: string;
  behavior: AgentBehavior;
  ageFrames: number;
  dropoutRemaining: number;
  loiterTurned: boolean;
}

const COAT_PALETTE = [
  '#334155',
  '#475569',
  '#1E3A5F',
  '#3F3F46',
  '#365314',
  '#7C2D12',
  '#1E293B',
];

export class PedestrianSimulator {
  public readonly width: number;
  public readonly height: number;
  public agents: SimAgent[] = [];

  private nextTrackId = 1;
  private frameCounter = 0;
  private seedState = 4219;

  constructor(width = 720, height = 440) {
    this.width = width;
    this.height = height;
    this.seedInitialCrowd('corridor', 'horizontal');
  }

  private rand(): number {
    // Deterministic LCG so initial demo frames are reproducible and smooth.
    this.seedState = (this.seedState * 1664525 + 1013904223) % 4294967296;
    return this.seedState / 4294967296;
  }

  public reset(scenario: DemoScenario, orientation: LineOrientation): void {
    this.agents = [];
    this.nextTrackId = 1;
    this.frameCounter = 0;
    this.seedState = 4219;
    this.seedInitialCrowd(scenario, orientation);
  }

  private seedInitialCrowd(scenario: DemoScenario, orientation: LineOrientation): void {
    const initialCount = scenario === 'busy_doorway' ? 4 : 3;
    for (let i = 0; i < initialCount; i++) {
      const behavior: AgentBehavior = i % 2 === 0 ? 'entry' : 'exit';
      this.spawnAgent(behavior, orientation, scenario, true);
    }
  }

  public spawnAgent(
    behavior: AgentBehavior,
    orientation: LineOrientation,
    scenario: DemoScenario = 'corridor',
    midFrame = false,
  ): void {
    const id = this.nextTrackId++;
    const coatColor = COAT_PALETTE[id % COAT_PALETTE.length];
    const baseWidth = 38 + Math.round(this.rand() * 8);
    const baseHeight = 94 + Math.round(this.rand() * 14);
    const confidence = Number((0.76 + this.rand() * 0.2).toFixed(2));
    const speedBase = scenario === 'busy_doorway' ? 2.3 : 1.85;
    const speed = speedBase + this.rand() * 0.8;

    let x = this.width / 2;
    let y = this.height / 2;
    let vx = 0;
    let vy = 0;

    const corridorMinX = scenario === 'busy_doorway' ? this.width * 0.3 : this.width * 0.16;
    const corridorMaxX = scenario === 'busy_doorway' ? this.width * 0.7 : this.width * 0.84;

    if (orientation === 'vertical') {
      y = this.height * (0.25 + this.rand() * 0.55);
      if (behavior === 'entry') {
        x = midFrame ? this.width * (0.12 + this.rand() * 0.2) : 28;
        vx = speed;
        vy = (this.rand() - 0.5) * 0.35;
      } else if (behavior === 'exit') {
        x = midFrame ? this.width * (0.68 + this.rand() * 0.2) : this.width - 28;
        vx = -speed;
        vy = (this.rand() - 0.5) * 0.35;
      } else {
        // Loiterer walks toward the line, pauses/oscillates, then turns back without crossing.
        x = 28;
        vx = speed * 0.85;
        vy = (this.rand() - 0.5) * 0.3;
      }
    } else {
      x = corridorMinX + this.rand() * (corridorMaxX - corridorMinX);
      if (behavior === 'entry') {
        y = midFrame ? this.height * (0.22 + this.rand() * 0.18) : 96;
        vy = speed;
        vx = (this.rand() - 0.5) * 0.45;
      } else if (behavior === 'exit') {
        y = midFrame ? this.height * (0.68 + this.rand() * 0.18) : this.height - 10;
        vy = -speed;
        vx = (this.rand() - 0.5) * 0.45;
      } else {
        // Loiterer walks from top to near y=42% of frame and turns back.
        y = 96;
        vy = speed * 0.8;
        vx = (this.rand() - 0.5) * 0.4;
      }
    }

    this.agents.push({
      id,
      x,
      y,
      vx,
      vy,
      width: baseWidth,
      height: baseHeight,
      confidence,
      stridePhase: this.rand() * Math.PI * 2,
      coatColor,
      behavior,
      ageFrames: 0,
      dropoutRemaining: 0,
      loiterTurned: false,
    });
  }

  public step(
    scenario: DemoScenario,
    orientation: LineOrientation,
    confidenceThreshold: number,
  ): TrackDetection[] {
    this.frameCounter += 1;

    // Maintain steady realistic foot traffic
    const spawnInterval = scenario === 'busy_doorway' ? 38 : 56;
    const maxAgents = scenario === 'busy_doorway' ? 9 : 6;
    if (this.frameCounter % spawnInterval === 0 && this.agents.length < maxAgents) {
      const r = this.rand();
      let behavior: AgentBehavior = r < 0.52 ? 'entry' : 'exit';
      if (scenario === 'stress_test' && r > 0.78) {
        behavior = 'loiterer';
      }
      this.spawnAgent(behavior, orientation, scenario, false);
    }

    const detections: TrackDetection[] = [];

    for (const agent of this.agents) {
      agent.ageFrames += 1;
      agent.stridePhase += 0.22;

      if (agent.behavior === 'loiterer' && !agent.loiterTurned) {
        const nearHoriz = orientation !== 'vertical' && agent.y >= this.height * 0.44;
        const nearVert = orientation === 'vertical' && agent.x >= this.width * 0.39;
        if (nearHoriz || nearVert) {
          agent.loiterTurned = true;
          agent.vx = -agent.vx;
          agent.vy = -agent.vy;
        }
      }

      // Subtle lateral sway while walking
      agent.x += agent.vx;
      agent.y += agent.vy;

      // Stress test simulates temporary 3-frame tracker occlusion without ID loss
      if (
        scenario === 'stress_test' &&
        agent.dropoutRemaining === 0 &&
        agent.ageFrames % 65 === 30 &&
        this.rand() < 0.35
      ) {
        agent.dropoutRemaining = 3;
      }

      if (agent.dropoutRemaining > 0) {
        agent.dropoutRemaining -= 1;
        continue;
      }

      if (agent.confidence < confidenceThreshold) {
        continue;
      }

      // Subtle bounding-box detector jitter (+/- 1px)
      const jitterX = (this.rand() - 0.5) * 1.4;
      const jitterY = (this.rand() - 0.5) * 1.4;
      const bbox: BBox = [
        agent.x - agent.width / 2 + jitterX,
        agent.y - agent.height + jitterY,
        agent.x + agent.width / 2 + jitterX,
        agent.y + jitterY,
      ];

      detections.push({
        trackId: agent.id,
        bbox,
        confidence: agent.confidence,
      });
    }

    // Remove agents that have exited the frame bounds
    this.agents = this.agents.filter(
      (a) =>
        a.x >= -40 &&
        a.x <= this.width + 40 &&
        a.y >= 40 &&
        a.y <= this.height + 70,
    );

    return detections;
  }
}
