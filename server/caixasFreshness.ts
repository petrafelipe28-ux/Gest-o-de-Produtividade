/** Agrupa leitores do mesmo servidor e limita verificações durante tráfego ativo. */
export class CaixasFreshness {
  private inFlight: Promise<void> | null = null;
  private nextProbe = 0;
  private nextValidation = 0;
  private nextForcedValidation = 0;
  private knownRevision: string | null = null;
  private lastError: unknown = null;

  constructor(private readonly operations: {
    probe: () => Promise<string | null>;
    reload: (validate: boolean) => Promise<{ revision: string; validated: boolean }>;
    now?: () => number;
  }) {}

  // A complete snapshot validated against Firebase during boot already meets the first check.
  seedValidated(revision:string):void{
    const now=this.operations.now?.()??Date.now();
    this.knownRevision=revision;this.nextProbe=now+5_000;
    this.nextValidation=now+15*60_000;this.nextForcedValidation=now+5*60_000;this.lastError=null;
  }

  invalidate(): void {
    this.nextProbe = 0;
    this.nextValidation = 0;
    this.lastError = null;
  }

  ensure(force = false): Promise<void> {
    if (this.inFlight) return this.inFlight;
    const now = this.operations.now?.() ?? Date.now();
    // Inclui cliques repetidos em Recarregar: uma chamada a cada 5s no máximo.
    if (now < this.nextProbe) return this.lastError ? Promise.reject(this.lastError) : Promise.resolve();
    this.inFlight = Promise.resolve().then(async () => {
      try {
        const revision = await this.operations.probe();
        const validate = (force && now >= this.nextForcedValidation) || now >= this.nextValidation;
        if (validate || (revision !== null && revision !== this.knownRevision)) {
          const loaded = await this.operations.reload(validate);
          this.knownRevision = loaded.revision;
          if (loaded.validated) {
            this.nextValidation = now + 15 * 60_000;
            this.nextForcedValidation = now + 5 * 60_000;
          }
        }
        this.lastError = null;
        this.nextProbe = now + 5_000;
      } catch (error) {
        this.lastError = error;
        const code = (error as { code?: string })?.code;
        const needsRestore = code === 'CAIXAS_SNAPSHOT_MISMATCH' || code === 'CAIXAS_RECOVERY_REQUIRED';
        // Divergência determinística não deve repetir centenas de leituras a cada atualização da tela.
        const quotaExceeded = String(code || '').includes('resource-exhausted');
        this.nextProbe = now + (quotaExceeded ? 6 * 60 * 60_000 : needsRestore ? 60 * 60_000 : 60_000);
        throw error;
      } finally { this.inFlight = null; }
    });
    return this.inFlight;
  }
}
