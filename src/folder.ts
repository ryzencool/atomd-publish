// A platform's theme templates: the files of its folder inside the themes
// folder the user set (`发布主题/公众号`), listed once until they change.
import { call, settings, vault } from "atomd";
import { str } from "./note";

export const ROOT = "发布主题";

export type TemplateFile = { name: string; path: string };

/** The themes folder the user set. */
export async function themesRoot(): Promise<string> {
  const s = await settings.get<{ themesFolder?: string }>();
  return str(s.themesFolder).replace(/^\/+|\/+$/g, "") || ROOT;
}

/** The template files of folder `sub` of the themes folder, whose names
 * match `ext`, and what each one is made into (`parse`), kept until they change. */
export class Templates<T> {
  private list: TemplateFile[] | null = null;
  private made = new Map<string, T>();

  constructor(
    readonly sub: string,
    private ext: RegExp,
    private parse: (path: string, text: string) => T,
  ) {}

  async folder(): Promise<string> {
    return `${await themesRoot()}/${this.sub}`;
  }

  async files(): Promise<TemplateFile[]> {
    if (this.list) return this.list;
    const folder = await this.folder();
    const page = await vault.queryFiles({ where: { folder }, limit: 200 }).catch(() => null);
    this.list = (page?.rows ?? [])
      .filter((f) => this.ext.test(f.path) && f.path.slice(0, f.path.lastIndexOf("/")) === folder)
      .map((f) => ({ name: f.path.split("/").pop()!, path: f.path }))
      .sort((a, b) => a.name.localeCompare(b.name));
    return this.list;
  }

  /** The file called `name`, with or without its extension. */
  async find(name: string): Promise<TemplateFile | null> {
    return (await this.files()).find((f) => f.name === name || f.name.replace(this.ext, "") === name) ?? null;
  }

  /** Template `name` as made by `parse`; null when there is no such file. */
  async get(name: string | null): Promise<T | null> {
    const file = name ? await this.find(name) : null;
    if (!file) return null;
    let t = this.made.get(file.path);
    if (!t) {
      const f = await vault.read(file.path).catch(() => null);
      t = this.parse(file.path, f?.text ?? "");
      this.made.set(file.path, t);
    }
    return t;
  }

  /** Makes `stem.ext` (`stem 2.ext`… when taken) holding `text`; its name. */
  async create(stem: string, ext: string, text: string): Promise<TemplateFile> {
    const folder = await this.folder();
    const names = new Set((await this.files()).map((f) => f.name));
    let name = `${stem}.${ext}`;
    for (let n = 2; names.has(name); n++) name = `${stem} ${n}.${ext}`;
    const path = `${folder}/${name}`;
    await call("atomd.vault.createFolder", { path: folder }).catch(() => {});
    await vault.create(path, { text });
    this.forget();
    return { name, path };
  }

  /** Whether `paths` touch the folder. */
  async inside(paths: (string | undefined)[]): Promise<boolean> {
    const folder = await this.folder();
    return paths.some((p) => !!p && p.startsWith(`${folder}/`));
  }

  forget() {
    this.list = null;
    this.made.clear();
  }
}
