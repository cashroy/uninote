/**
 * A value that is loaded again after it is marked stale, by whoever asks next. Only one load runs at a
 * time: with two, the older could finish last and put back what was true before the change.
 */
export class Fresh<T> {
  private stale = true;
  private value: T | undefined;
  private loading: Promise<void> | undefined;
  private readonly load: () => Promise<T>;
  constructor(load: () => Promise<T>) {
    this.load = load;
  }

  mark() {
    this.stale = true;
  }

  async get(): Promise<T> {
    while (this.stale || this.loading) {
      this.loading ??= (async () => {
        this.stale = false;
        try {
          this.value = await this.load();
        } catch (error) {
          this.stale = true;
          throw error;
        } finally {
          this.loading = undefined;
        }
      })();
      await this.loading;
    }
    return this.value as T;
  }
}
