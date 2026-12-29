import {CONFIG} from '../config';

/**
 * Messages exchanged between tabs via BroadcastChannel. `busy`: the sender
 * has requests to send; a copy of the script from before v10 leaves it out
 * and counts as busy.
 */
type TabMessage =
  | {type: 'join'; id: string; busy?: boolean}
  | {type: 'pong'; id: string; busy?: boolean}
  | {type: 'ping'; id: string; busy?: boolean}
  | {type: 'leave'; id: string}
  | {type: 'backoff'; until: number};

/**
 * Coordinates rate limiting across browser tabs via BroadcastChannel.
 * Tracks which tabs are sending requests and notifies listeners on changes
 * so that each can adjust its share of the global rate budget. A tab with
 * nothing to send takes no share: a profile left open in another tab used to
 * halve the speed of a sync for as long as it stood there.
 */
export class TabCoordinator {
  private channel: BroadcastChannel | null = null;
  private readonly tabId: string;
  /** Every open tab, this one included, by id. */
  private readonly tabs = new Map<string, {lastSeen: number; busy: boolean}>();
  private busy = false;
  /** The count listeners were last told. */
  private toldCount = 1;
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  private readonly boundBeforeUnload: () => void;

  /** Called when {@link getTabCount} changes. */
  onTabCountChange: ((count: number) => void) | null = null;
  /** Called when a backoff signal is received from another tab. */
  onBackoffReceived: ((until: number) => void) | null = null;

  constructor() {
    this.tabId =
      typeof crypto !== 'undefined' && crypto.randomUUID
        ? crypto.randomUUID()
        : Math.random().toString(36).slice(2);

    this.boundBeforeUnload = () => this.destroy();
  }

  /** Start tab coordination: join the channel, begin heartbeat. */
  start(): void {
    if (typeof BroadcastChannel === 'undefined') return; // Fallback: single-tab mode

    const cfg = CONFIG.TAB_COORDINATOR;
    try {
      this.channel = new BroadcastChannel(cfg.channelName);
    } catch {
      return; // Cannot create channel — stay in single-tab mode
    }

    this.channel.onmessage = (e: MessageEvent<TabMessage>) =>
      this.handleMessage(e.data);

    // Register this tab
    this.see(this.tabId, this.busy);
    this.broadcast({type: 'join', id: this.tabId, busy: this.busy});

    // Heartbeat: keep-alive + stale cleanup
    this.heartbeatTimer = setInterval(() => {
      this.broadcast({type: 'ping', id: this.tabId, busy: this.busy});
      this.cleanupStaleTabs();
    }, cfg.heartbeatInterval);

    window.addEventListener('beforeunload', this.boundBeforeUnload);
  }

  /** Gracefully leave the coordination channel. */
  destroy(): void {
    if (this.heartbeatTimer !== null) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    this.broadcast({type: 'leave', id: this.tabId});
    this.channel?.close();
    this.channel = null;
    window.removeEventListener('beforeunload', this.boundBeforeUnload);
  }

  /** Broadcast a 429-backoff signal to all other tabs. */
  broadcastBackoff(until: number): void {
    this.broadcast({type: 'backoff', until});
  }

  /** This tab started or stopped sending requests; the others are told. */
  setBusy(busy: boolean): void {
    if (busy === this.busy) return;
    this.busy = busy;
    this.broadcast({type: 'ping', id: this.tabId, busy});
  }

  /** Tabs sharing the rate: this one and the others that are sending. */
  getTabCount(): number {
    let count = 1;
    for (const [id, tab] of this.tabs) {
      if (id !== this.tabId && tab.busy) count++;
    }
    return count;
  }

  private see(id: string, busy = true): void {
    this.tabs.set(id, {lastSeen: Date.now(), busy});
  }

  private handleMessage(msg: TabMessage): void {
    switch (msg.type) {
      case 'join':
        this.see(msg.id, msg.busy);
        // Respond so the new tab knows about us
        this.broadcast({type: 'pong', id: this.tabId, busy: this.busy});
        this.notifyTabCountChange();
        break;
      case 'pong':
      case 'ping':
        this.see(msg.id, msg.busy);
        this.notifyTabCountChange();
        break;
      case 'leave':
        this.tabs.delete(msg.id);
        this.notifyTabCountChange();
        break;
      case 'backoff':
        this.onBackoffReceived?.(msg.until);
        break;
    }
  }

  private broadcast(msg: TabMessage): void {
    try {
      this.channel?.postMessage(msg);
    } catch {
      // The channel is closed: this tab is leaving and has no one to tell.
    }
  }

  private cleanupStaleTabs(): void {
    const now = Date.now();
    const staleTimeout = CONFIG.TAB_COORDINATOR.staleTimeout;
    for (const [id, tab] of this.tabs) {
      if (id !== this.tabId && now - tab.lastSeen > staleTimeout) {
        this.tabs.delete(id);
      }
    }
    this.notifyTabCountChange();
  }

  private notifyTabCountChange(): void {
    const count = this.getTabCount();
    if (count === this.toldCount) return;
    this.toldCount = count;
    this.onTabCountChange?.(count);
  }
}
