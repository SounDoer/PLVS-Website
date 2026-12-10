import { it, expect, vi } from "vitest";
import { JSDOM } from "jsdom";
import { readFileSync } from "node:fs";
import { withAnalytics, pinHomepageRelease } from "./build-website.mjs";
const read = (path) =>
  readFileSync(new URL("../website/" + path, import.meta.url), "utf8");
const policy =
  '<h2 id="release-analytics">Website Analytics</h2> plvs-api.soundoer.com';
const page = pinHomepageRelease(read("index.html"), {
  productVersion: "1.2.3",
  releaseAssets: {
    windowsInstaller: "setup.exe",
    windowsPortable: "portable.zip",
    linuxDeb: "linux.deb",
    macosDmg: "apple.dmg",
  },
});
it("keeps collection off with the old policy", () => {
  expect(withAnalytics(page, "<main>Website</main>")).toBe(page);
  expect(withAnalytics(page, policy)).toContain("/assets/release-events.js");
});
it.each(["slow", "blocked", "throw"])(
  "preserves all four download destinations when the API is %s",
  (mode) => {
    const call = vi.fn(() => {
      if (mode === "slow") return new Promise(() => {});
      if (mode === "throw") throw Error("blocked");
      return Promise.reject(Error("offline"));
    });
    const { window: w } = new JSDOM(page, {
      runScripts: "outside-only",
      url: "https://plvs.soundoer.com/?utm_source=Bilibili&utm_campaign=v0.9.0&utm_content=clip2&private=hello",
    });
    w.fetch = call;
    w.eval(
      w.document.scripts[w.document.scripts.length - 1].textContent +
        "\n" +
        read("assets/release-events.js"),
    );
    const links = [...w.document.querySelectorAll("#platform-grid a")];
    expect(links).toHaveLength(4);
    for (const link of links) {
      const href = link.href;
      let stopped;
      w.addEventListener(
        "click",
        (e) => {
          stopped = e.defaultPrevented;
          e.preventDefault();
        },
        { once: true },
      );
      link.click();
      expect(stopped).toBe(false);
      expect(link.href).toBe(href);
      expect(href).toMatch(
        /^https:\/\/github.com\/SounDoer\/PLVS\/releases\/download\/v1.2.3\//,
      );
    }
    expect(call).toHaveBeenCalledTimes(5);
    expect(
      call.mock.calls.map(([, opts]) => JSON.parse(opts.body).target).sort(),
    ).toEqual(["linux", "mac", "visit", "winInstall", "winPortable"]);
    for (const [, opts] of call.mock.calls) {
      expect(opts.referrerPolicy).toBe("no-referrer");
      expect(JSON.parse(opts.body)).toMatchObject({
        source: "bilibili",
        campaign: "v0.9.0",
        content: "clip2",
        tag: "v1.2.3",
      });
      expect(opts.body).not.toContain("hello");
    }
    w.close();
  },
);
it.each(["globalPrivacyControl", "doNotTrack"])(
  "honours %s before attaching listeners",
  (key) => {
    const { window: w } = new JSDOM(page, {
      runScripts: "outside-only",
      url: "https://plvs.soundoer.com/",
    });
    Object.defineProperty(w.navigator, key, {
      value: key === "doNotTrack" ? "1" : true,
    });
    w.fetch = vi.fn();
    w.eval(
      w.document.scripts[w.document.scripts.length - 1].textContent +
        "\n" +
        read("assets/release-events.js"),
    );
    w.document
      .querySelector("#platform-grid a")
      .dispatchEvent(new w.Event("click", { bubbles: true }));
    expect(w.fetch).not.toHaveBeenCalled();
    w.close();
  },
);
