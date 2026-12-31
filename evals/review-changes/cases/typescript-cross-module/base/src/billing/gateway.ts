export interface BillingGateway {
  openAccount(email: string): Promise<string>;
}
