import { HttpTestingController, TestRequest } from '@angular/common/http/testing';

/** Waits (a few event-loop turns) until a request to `url` is issued, then returns it. */
export async function nextRequest(http: HttpTestingController, url: string): Promise<TestRequest> {
  for (let i = 0; i < 20; i++) {
    const found = http.match(url);
    if (found.length > 0) {
      return found[0];
    }
    await new Promise((r) => setTimeout(r, 0));
  }
  return http.expectOne(url);
}
