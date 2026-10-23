/** Impede que uma resposta antiga sobrescreva a busca/página mais recente. */
export class LatestRequest {
  private sequence = 0;
  start(): number { return ++this.sequence; }
  isCurrent(sequence: number): boolean { return sequence === this.sequence; }
}
