/**
 * RegistryPlugList — the lazily loaded list of registry plugs and versions
 * at the bottom of /docs/plugs.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { RegistryPlugList } from "@/components/RegistryPlugList";

const API: Record<string, unknown> = {
  "/api/v1/plugs": {
    plugs: [
      {
        name: "postgres",
        type: "ASSET",
        description: "Shared PostgreSQL database container.",
        commands: [],
        latest_version: "19.0",
      },
      {
        name: "django",
        type: "APP",
        description: "Django app",
        commands: ["manage"],
        latest_version: "1.0.0",
      },
    ],
  },
  "/api/v1/plugs/postgres": {
    versions: [
      { version: "19.0" },
      { version: "18.7" },
      { version: "17.12" },
      { version: "16.16" },
    ],
  },
  "/api/v1/plugs/django": { versions: [{ version: "1.0.0" }] },
};

function fakeFetch(api: Record<string, unknown> = API) {
  return vi.fn(async (url: string) =>
    url in api
      ? Response.json(api[url])
      : Response.json({ error: { message: "nope" } }, { status: 500 }),
  ) as unknown as typeof fetch;
}

let observers: { callback: IntersectionObserverCallback }[] = [];

beforeEach(() => {
  observers = [];
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      constructor(callback: IntersectionObserverCallback) {
        observers.push({ callback });
      }
      observe() {}
      disconnect() {}
    },
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function scrollIntoView() {
  act(() => {
    for (const o of observers)
      o.callback(
        [{ isIntersecting: true } as IntersectionObserverEntry],
        {} as IntersectionObserver,
      );
  });
}

describe("RegistryPlugList", () => {
  it("fetches nothing until the list nears the viewport", () => {
    const fetchImpl = fakeFetch();
    render(<RegistryPlugList fetchImpl={fetchImpl} />);
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Search plugs")).toHaveProperty(
      "disabled",
      true,
    );
  });

  it("loads plugs, then each plug's versions, from the public API", async () => {
    const fetchImpl = fakeFetch();
    render(<RegistryPlugList fetchImpl={fetchImpl} />);
    scrollIntoView();

    const versions = await screen.findByLabelText("postgres versions");
    expect(versions.textContent).toBe("19.018.717.1216.16");
    expect(screen.getByRole("link", { name: "postgres" })).toHaveProperty(
      "href",
      expect.stringContaining("/docs/plugs/postgres"),
    );
    expect(screen.getByRole("link", { name: "django" })).toHaveProperty(
      "href",
      expect.stringContaining("/docs/plugs/django"),
    );
    expect(vi.mocked(fetchImpl).mock.calls.map((c) => c[0])).toEqual([
      "/api/v1/plugs",
      "/api/v1/plugs/postgres",
      "/api/v1/plugs/django",
    ]);
  });

  it("filters by name, type, description or command", async () => {
    render(<RegistryPlugList fetchImpl={fakeFetch()} />);
    scrollIntoView();
    await screen.findByLabelText("django versions");

    fireEvent.change(screen.getByLabelText("Search plugs"), {
      target: { value: "manage" },
    });
    expect(screen.queryByText("postgres")).toBeNull();
    expect(screen.getByText("django")).toBeDefined();

    fireEvent.change(screen.getByLabelText("Search plugs"), {
      target: { value: "zzz" },
    });
    expect(screen.getByText('No plugs match "zzz".')).toBeDefined();
  });

  it("shows an error with a retry when the list fails", async () => {
    const fetchImpl = fakeFetch({});
    render(<RegistryPlugList fetchImpl={fetchImpl} />);
    scrollIntoView();
    const retry = await screen.findByRole("button", { name: "Retry" });
    expect(screen.getByText(/Couldn.t load the plug registry/)).toBeDefined();

    vi.mocked(fetchImpl).mockImplementation(fakeFetch());
    fireEvent.click(retry);
    await waitFor(() =>
      expect(screen.getByLabelText("postgres versions")).toBeDefined(),
    );
  });

  it("falls back to the latest version when a plug's versions fail", async () => {
    const api = { ...API };
    delete api["/api/v1/plugs/django"];
    render(<RegistryPlugList fetchImpl={fakeFetch(api)} />);
    scrollIntoView();
    await screen.findByLabelText("postgres versions");
    await waitFor(() => expect(screen.getByText("1.0.0")).toBeDefined());
    expect(screen.queryByLabelText("django versions")).toBeNull();
  });
});
