export interface SceneColors {
  readonly bg: string;
  readonly panel: string;
  readonly cyan: string;
  readonly violet: string;
  readonly red: string;
  readonly teal: string;
  readonly amber: string;
}

export interface SceneConfig {
  readonly PLANET_RADIUS: number;
  readonly ORBIT_RADIUS: number;
  readonly T0_DAYS: number;
  readonly FREEZE_DAYS: number;
  readonly TOTAL_REVOLUTIONS: number;
  readonly STAR_COUNT: number;
  readonly DEBRIS_BG_COUNT: number;
  readonly EARTH_TEXTURE_PATH: string;
  readonly COLORS: SceneColors;
}

export const SCENE_CONFIG: SceneConfig = {
  PLANET_RADIUS: 6,
  ORBIT_RADIUS: 10,
  T0_DAYS: 7,
  FREEZE_DAYS: 2,
  TOTAL_REVOLUTIONS: 3,
  STAR_COUNT: 2000,
  DEBRIS_BG_COUNT: 40,
  EARTH_TEXTURE_PATH: "/textures/earth_day.jpg",
  COLORS: {
    bg: "#05080F",
    panel: "#0C1424",
    cyan: "#22D3EE",
    violet: "#8B8CF8",
    red: "#E5533D",
    teal: "#2BB3A8",
    amber: "#F2A93B",
  },
};
