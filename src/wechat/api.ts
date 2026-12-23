// The WeChat Official Account API: a token, images and the draft box.
// https://developers.weixin.qq.com/doc/subscription/api/draftbox/draftmanage/api_draft_add.html

const API = "https://api.weixin.qq.com/cgi-bin";

export type Account = { appId: string; appSecret: string };

/** What WeChat answered with an `errcode`, or a failure on the way. */
export class WechatError extends Error {
  constructor(public code: number, message: string, public ip: string | null = null) {
    super(message);
  }
}

type Answer = { errcode?: number; errmsg?: string } & Record<string, unknown>;

async function answer(res: Response): Promise<Answer> {
  let body: Answer;
  try {
    body = (await res.json()) as Answer;
  } catch {
    throw new WechatError(-1, `HTTP ${res.status}`);
  }
  if (body.errcode) {
    const msg = String(body.errmsg ?? "");
    // 40164: "invalid ip 1.2.3.4 ipv6 ::ffff:1.2.3.4, not in whitelist …"
    const ip = /invalid ip ([0-9a-fA-F.:]+)/.exec(msg)?.[1] ?? null;
    throw new WechatError(body.errcode, msg, ip);
  }
  return body;
}

const TOKEN_EXPIRED = new Set([40001, 40014, 42001]);

/** One account's calls; the token is asked for once and again when it expires. */
export class Wechat {
  private token: { value: string; until: number } | null = null;

  constructor(private account: Account) {}

  private async accessToken(force = false): Promise<string> {
    if (!force && this.token && Date.now() < this.token.until) return this.token.value;
    const res = await fetch(`${API}/stable_token`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ grant_type: "client_credential", appid: this.account.appId, secret: this.account.appSecret, force_refresh: force }),
    });
    const a = await answer(res);
    const value = String(a.access_token ?? "");
    if (!value) throw new WechatError(-1, "no access_token");
    this.token = { value, until: Date.now() + (Number(a.expires_in ?? 7200) - 300) * 1000 };
    return value;
  }

  /** `send(token)`, once more with a new token when WeChat says it expired. */
  private async call(send: (token: string) => Promise<Response>): Promise<Answer> {
    try {
      return await answer(await send(await this.accessToken()));
    } catch (e) {
      if (e instanceof WechatError && TOKEN_EXPIRED.has(e.code)) return answer(await send(await this.accessToken(true)));
      throw e;
    }
  }

  /** An image for the article's body: its URL on WeChat (jpg/png under 1 MB). */
  async uploadImage(bytes: Uint8Array<ArrayBuffer>, name: string, mime: string): Promise<string> {
    const a = await this.call((token) => {
      const form = new FormData();
      form.append("media", new Blob([bytes], { type: mime }), name);
      return fetch(`${API}/media/uploadimg?access_token=${token}`, { method: "POST", body: form });
    });
    return String(a.url ?? "");
  }

  /** A lasting image (a cover, or a body image too big or of a kind uploadimg refuses). */
  async addImage(bytes: Uint8Array<ArrayBuffer>, name: string, mime: string): Promise<{ mediaId: string; url: string }> {
    const a = await this.call((token) => {
      const form = new FormData();
      form.append("media", new Blob([bytes], { type: mime }), name);
      return fetch(`${API}/material/add_material?access_token=${token}&type=image`, { method: "POST", body: form });
    });
    return { mediaId: String(a.media_id ?? ""), url: String(a.url ?? "") };
  }

  async addDraft(article: DraftArticle): Promise<string> {
    const a = await this.call((token) =>
      fetch(`${API}/draft/add?access_token=${token}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ articles: [article] }),
      }),
    );
    return String(a.media_id ?? "");
  }

  async updateDraft(mediaId: string, article: DraftArticle): Promise<void> {
    await this.call((token) =>
      fetch(`${API}/draft/update?access_token=${token}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ media_id: mediaId, index: 0, articles: article }),
      }),
    );
  }
}

export type DraftArticle = {
  title: string;
  author?: string;
  digest?: string;
  content: string;
  content_source_url?: string;
  thumb_media_id: string;
  need_open_comment?: 0 | 1;
  only_fans_can_comment?: 0 | 1;
};

/** The official limits (draft/add), in characters. */
export const LIMITS = { title: 32, author: 16, digest: 120, contentBytes: 1_000_000 };

/** A draft that WeChat no longer has (published, deleted): add a new one. */
export const GONE = new Set([40007, 53600]);
