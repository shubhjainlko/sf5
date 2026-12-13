// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { OrbitGuardBrand } from "./OrbitGuardBrand";

describe("OrbitGuardBrand", () => {
  afterEach(() => {
    cleanup();
  });

  it("renders square brand emblem when variant is icon", () => {
    render(<OrbitGuardBrand variant="icon" size="md" label="OrbitGuard AI" />);
    const img = screen.getByRole("img", { name: "OrbitGuard AI" });
    expect(img.getAttribute("src")).toBe("/orbitguard-icon.png");
  });

  it("renders horizontal metallic wordmark lockup when variant is lockup", () => {
    render(<OrbitGuardBrand variant="lockup" size="md" label="ORBITGUARD AI" />);
    const img = screen.getByRole("img", { name: "ORBITGUARD AI" });
    expect(img.getAttribute("src")).toBe("/orbitguard-logo.png");
    expect(screen.getByText("ORBITGUARD AI")).toBeTruthy();
  });
});
