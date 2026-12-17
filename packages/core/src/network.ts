/** Central boundary for app-initiated network work. OS/browser connectivity and capability auth remain authoritative. */
export class NetworkGateway {
  async run<T>(operation: () => Promise<T>): Promise<T> {
    return operation();
  }

  async request(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
    return fetch(input, init);
  }
}
