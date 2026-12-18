import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('@clerk/nextjs/server', () => ({
  createRouteMatcher: (patterns: string[]) => (req: Request) => patterns.some(pattern => new RegExp(`^${pattern}$`).test(new URL(req.url).pathname)),
  clerkMiddleware: (handler: (auth: () => Promise<unknown>, req: Request) => unknown) => (req: Request) => handler(async () => ({ userId: null, redirectToSignIn: () => ({ redirect: 'sign-in' }) }), req),
  clerkClient: vi.fn(),
}))
vi.mock('next/server', () => ({ NextResponse: { next: () => ({ allowed: true }) } }))

afterEach(() => { vi.unstubAllEnvs(); vi.resetModules() })
describe('UX-07b gallery access', () => {
  it('redirects signed-out people like every other protected route', async () => {
    vi.stubEnv('E2E_BYPASS_AUTH', '')
    vi.stubEnv('NEXT_PUBLIC_E2E_BYPASS_AUTH', '')
    const { default: proxy } = await import('@/proxy')
    expect(await proxy(new Request('https://resonate.example/design'))).toEqual({ redirect: 'sign-in' })
    expect(await proxy(new Request('https://resonate.example/ideas'))).toEqual({ redirect: 'sign-in' })
    expect(await proxy(new Request('https://resonate.example/sign-in'))).toBeUndefined()
  })
})
