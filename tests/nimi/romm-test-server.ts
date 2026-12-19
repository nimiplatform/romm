import http from 'node:http';
import { URL } from 'node:url';

export interface RommWireTestServer {
  readonly origin: string;
  readonly username: string;
  readonly password: string;
  readonly accessToken: string;
  readonly refreshToken: string;
  readonly clientApiToken: string;
  readonly coverBytes: Buffer;
  readonly requestLog: Array<{
    readonly method: string;
    readonly url: string;
    readonly authorization: string | undefined;
  }>;
  readonly close: () => Promise<void>;
}

const SAMPLE_COVER_PNG = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da636460f8cf00000006000557bfabd40000000049454e44ae426082',
  'hex',
);

export async function startRommWireTestServer(): Promise<RommWireTestServer> {
  const username = 'retro_player';
  const password = 'romm-test-password-99';
  const accessToken = 'romm_oauth_access_token_xyz987';
  const refreshToken = 'romm_oauth_refresh_token_abc321';
  const clientApiToken = 'rmm_client_api_token_456';
  const expectedBasic = `Basic ${Buffer.from(`${username}:${password}`, 'utf8').toString('base64')}`;

  const platforms = [
    {
      id: 1,
      slug: 'snes',
      fs_slug: 'snes',
      name: 'Super Nintendo Entertainment System',
      display_name: 'SNES',
      custom_name: 'SNES',
      rom_count: 2,
      fs_size_bytes: 7_340_032,
      category: 'Console',
      generation: 4,
      first_release_year: 1990,
      family_name: 'Nintendo',
      url_logo: null,
      firmware: [],
      is_unidentified: false,
      is_identified: true,
      missing_from_fs: false,
      created_at: '2025-01-10T10:00:00Z',
      updated_at: '2026-02-10T10:00:00Z',
    },
    {
      id: 2,
      slug: 'gba',
      fs_slug: 'gba',
      name: 'Game Boy Advance',
      display_name: 'Game Boy Advance',
      custom_name: null,
      rom_count: 1,
      fs_size_bytes: 16_777_216,
      category: 'Portable Console',
      generation: 6,
      first_release_year: 2001,
      family_name: 'Game Boy',
      url_logo: null,
      firmware: [],
      is_unidentified: false,
      is_identified: true,
      missing_from_fs: false,
      created_at: '2025-01-10T10:00:00Z',
      updated_at: '2026-02-10T10:00:00Z',
    },
  ];

  const roms = [
    {
      id: 101,
      igdb_id: 1026,
      ss_id: 2210,
      moby_id: 345,
      ra_id: 146,
      platform_id: 1,
      platform_slug: 'snes',
      platform_fs_slug: 'snes',
      platform_custom_name: 'SNES',
      platform_display_name: 'SNES',
      fs_name: 'Chrono Trigger (USA).sfc',
      fs_name_no_tags: 'Chrono Trigger',
      fs_name_no_ext: 'Chrono Trigger (USA)',
      fs_extension: 'sfc',
      fs_path: 'snes',
      fs_size_bytes: 4_194_304,
      name: 'Chrono Trigger',
      slug: 'chrono-trigger',
      summary: 'A time-traveling JRPG classic across eras from 65,000,000 BC to 2300 AD.',
      alternative_names: ['CT'],
      metadatum: {
        rom_id: 101,
        genres: ['Role-playing (RPG)', 'Adventure'],
        franchises: ['Chrono'],
        collections: ['Chrono'],
        companies: ['Square'],
        publishers: ['Square'],
        developers: ['Square'],
        game_modes: ['Single player'],
        age_ratings: ['E'],
        player_count: '1',
        first_release_date: 794880000000, // 1995-03-11 UTC
        average_rating: 96,
      },
      path_cover_small: '/assets/romm/resources/roms/1/101/cover/small.png?ts=1',
      path_cover_large: '/assets/romm/resources/roms/1/101/cover/big.png?ts=1',
      url_cover: 'https://images.igdb.com/igdb/image/upload/t_cover_big/co1234.jpg',
      has_manual: true,
      path_manual: '/assets/romm/resources/roms/1/101/manual/manual.pdf',
      revision: 'Rev 1',
      version: null,
      regions: ['USA'],
      languages: ['English'],
      rom_user: {
        backlogged: true,
        now_playing: false,
        rating: 10,
        completion: 0,
        status: null,
        last_played: null,
      },
      user_saves: [{ id: 1, file_name: 'chrono.srm' }],
      user_states: [],
      user_screenshots: [],
      user_collections: [{ id: 10, name: '16-Bit RPG Essentials' }],
    },
    {
      id: 102,
      igdb_id: 1103,
      ss_id: 2211,
      moby_id: null,
      ra_id: 228,
      platform_id: 1,
      platform_slug: 'snes',
      platform_fs_slug: 'snes',
      platform_custom_name: 'SNES',
      platform_display_name: 'SNES',
      fs_name: 'Super Metroid (Japan, USA).sfc',
      fs_name_no_tags: 'Super Metroid',
      fs_name_no_ext: 'Super Metroid (Japan, USA)',
      fs_extension: 'sfc',
      fs_path: 'snes',
      fs_size_bytes: 3_145_728,
      name: 'Super Metroid',
      slug: 'super-metroid',
      summary: 'Samus Aran returns to Planet Zebes to recover the last Metroid larva.',
      alternative_names: [],
      metadatum: {
        rom_id: 102,
        genres: ['Platform', 'Adventure', 'Shooter'],
        franchises: ['Metroid'],
        collections: ['Metroid'],
        companies: ['Nintendo R&D1'],
        publishers: ['Nintendo'],
        developers: ['Nintendo R&D1'],
        game_modes: ['Single player'],
        age_ratings: ['E'],
        player_count: '1',
        first_release_date: 764035200000, // 1994-03-19 UTC
        average_rating: 95,
      },
      path_cover_small: '/assets/romm/resources/roms/1/102/cover/small.png?ts=1',
      path_cover_large: '/assets/romm/resources/roms/1/102/cover/big.png?ts=1',
      url_cover: null,
      has_manual: false,
      path_manual: null,
      revision: null,
      version: null,
      regions: ['USA', 'Japan'],
      languages: ['English', 'Japanese'],
      rom_user: {
        backlogged: false,
        now_playing: true,
        rating: 9,
        completion: 45,
        status: 'playing',
        last_played: '2026-02-09T20:00:00Z',
      },
      user_saves: [],
      user_states: [{ id: 2, file_name: 'super_metroid.state' }],
      user_screenshots: [],
      user_collections: [{ id: 11, name: 'Metroidvania Favorites' }],
    },
    {
      id: 201,
      igdb_id: 1510,
      ss_id: 4100,
      moby_id: null,
      ra_id: 775,
      platform_id: 2,
      platform_slug: 'gba',
      platform_fs_slug: 'gba',
      platform_custom_name: null,
      platform_display_name: 'Game Boy Advance',
      fs_name: 'Advance Wars (USA).gba',
      fs_name_no_tags: 'Advance Wars',
      fs_name_no_ext: 'Advance Wars (USA)',
      fs_extension: 'gba',
      fs_path: 'gba',
      fs_size_bytes: 16_777_216,
      name: 'Advance Wars',
      slug: 'advance-wars',
      summary: 'Turn-based tactical warfare leading Orange Star commanding officers.',
      alternative_names: [],
      metadatum: {
        rom_id: 201,
        genres: ['Turn-based strategy (TBS)', 'Tactical'],
        franchises: ['Wars'],
        collections: ['Wars'],
        companies: ['Intelligent Systems'],
        publishers: ['Nintendo'],
        developers: ['Intelligent Systems'],
        game_modes: ['Single player', 'Multiplayer'],
        age_ratings: ['E'],
        player_count: '1-4',
        first_release_date: 1000080000000, // 2001-09-10 UTC
        average_rating: 91,
      },
      path_cover_small: '/assets/romm/resources/roms/2/201/cover/small.png?ts=1',
      path_cover_large: '/assets/romm/resources/roms/2/201/cover/big.png?ts=1',
      url_cover: null,
      has_manual: false,
      path_manual: null,
      revision: 'Rev 1',
      version: null,
      regions: ['USA'],
      languages: ['English'],
      rom_user: {
        backlogged: true,
        now_playing: false,
        rating: 0,
        completion: 0,
        status: null,
        last_played: null,
      },
      user_saves: [],
      user_states: [],
      user_screenshots: [],
      user_collections: [],
    },
  ];

  const collections = [
    {
      id: 10,
      name: '16-Bit RPG Essentials',
      description: 'Must-play golden-era role-playing classics.',
      rom_ids: [101],
      rom_count: 1,
      path_cover_small: '/assets/romm/resources/roms/1/101/cover/small.png?ts=1',
      path_cover_large: '/assets/romm/resources/roms/1/101/cover/big.png?ts=1',
      path_covers_small: ['/assets/romm/resources/roms/1/101/cover/small.png?ts=1'],
      path_covers_large: ['/assets/romm/resources/roms/1/101/cover/big.png?ts=1'],
      is_public: true,
      is_favorite: false,
      owner_username: username,
      user_id: 7,
      created_at: '2026-01-02T00:00:00Z',
      updated_at: '2026-02-02T00:00:00Z',
    },
    {
      id: 11,
      name: 'Metroidvania Favorites',
      description: 'Exploration action classics.',
      rom_ids: [102],
      rom_count: 1,
      path_cover_small: '/assets/romm/resources/roms/1/102/cover/small.png?ts=1',
      path_cover_large: '/assets/romm/resources/roms/1/102/cover/big.png?ts=1',
      path_covers_small: ['/assets/romm/resources/roms/1/102/cover/small.png?ts=1'],
      path_covers_large: ['/assets/romm/resources/roms/1/102/cover/big.png?ts=1'],
      is_public: false,
      is_favorite: true,
      owner_username: username,
      user_id: 7,
      created_at: '2026-01-05T00:00:00Z',
      updated_at: '2026-02-05T00:00:00Z',
    },
  ];

  const requestLog: RommWireTestServer['requestLog'] = [];

  const isAuthorized = (authHeader: string | undefined): boolean => {
    if (!authHeader) return false;
    return (
      authHeader === `Bearer ${accessToken}` ||
      authHeader === `Bearer ${clientApiToken}` ||
      authHeader === expectedBasic
    );
  };

  const readBody = (req: http.IncomingMessage): Promise<string> =>
    new Promise((resolve) => {
      const chunks: Buffer[] = [];
      req.on('data', (chunk: Buffer) => chunks.push(chunk));
      req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    });

  const sendJson = (
    res: http.ServerResponse,
    statusCode: number,
    payload: unknown,
    extraHeaders: Record<string, string> = {},
  ) => {
    res.writeHead(statusCode, {
      'Content-Type': 'application/json',
      'Set-Cookie': 'romm_session=should-be-stripped-by-proxy; HttpOnly',
      ...extraHeaders,
    });
    res.end(JSON.stringify(payload));
  };

  const server = http.createServer(async (req, res) => {
    const method = req.method || 'GET';
    const rawUrl = req.url || '/';
    const parsed = new URL(rawUrl, 'http://127.0.0.1');
    const authHeader = req.headers.authorization;
    requestLog.push({ method, url: rawUrl, authorization: authHeader });

    // 1. Unauthenticated GET /api/heartbeat
    if (method === 'GET' && parsed.pathname === '/api/heartbeat') {
      sendJson(res, 200, {
        SYSTEM: {
          VERSION: '4.1.2',
          GIT_BRANCH: 'master',
          SHOW_SETUP_WIZARD: false,
        },
        METADATA_SOURCES: {
          ANY_SOURCE_ENABLED: true,
          IGDB_API_ENABLED: true,
          SS_API_ENABLED: true,
        },
      });
      return;
    }

    // 2. Unauthenticated POST /api/token (OAuth2 password grant)
    if (method === 'POST' && parsed.pathname === '/api/token') {
      const body = await readBody(req);
      const form = new URLSearchParams(body);
      const grantType = form.get('grant_type') || 'password';
      const reqUser = form.get('username');
      const reqPass = form.get('password');

      if (grantType !== 'password') {
        sendJson(res, 400, { detail: 'Unsupported grant_type' });
        return;
      }
      if (reqUser !== username || reqPass !== password) {
        sendJson(res, 401, { detail: 'Invalid username or password' });
        return;
      }
      sendJson(res, 200, {
        access_token: accessToken,
        token_type: 'bearer',
        expires: 900,
        refresh_token: refreshToken,
        refresh_expires: 1_209_600,
      });
      return;
    }

    // All remaining endpoints require valid Bearer or Basic auth
    if (!isAuthorized(authHeader)) {
      sendJson(res, 401, { detail: 'Not authenticated' });
      return;
    }

    // 3. GET /api/users/me
    if (method === 'GET' && parsed.pathname === '/api/users/me') {
      sendJson(res, 200, {
        id: 7,
        username,
        email: 'retro@selfhosted.local',
        enabled: true,
        role: 'admin',
        oauth_scopes: [
          'me.read',
          'platforms.read',
          'roms.read',
          'collections.read',
          'assets.read',
          'roms.user.read',
        ],
        avatar_path: '',
      });
      return;
    }

    // 4. GET /api/platforms
    if (method === 'GET' && parsed.pathname === '/api/platforms') {
      sendJson(res, 200, platforms);
      return;
    }

    // 5. GET /api/collections
    if (method === 'GET' && parsed.pathname === '/api/collections') {
      sendJson(res, 200, collections);
      return;
    }

    // 6. GET /api/stats
    if (method === 'GET' && parsed.pathname === '/api/stats') {
      sendJson(res, 200, {
        PLATFORMS: platforms.length,
        ROMS: roms.length,
        SAVES: 1,
        STATES: 1,
        SCREENSHOTS: 0,
        TOTAL_FILESIZE_BYTES: roms.reduce((sum, r) => sum + r.fs_size_bytes, 0),
      });
      return;
    }

    // 7. GET /api/roms (filter by platform_id / platform_ids, collection_id, search_term, limit, offset)
    if (method === 'GET' && parsed.pathname === '/api/roms') {
      const platformFilterRaw =
        parsed.searchParams.get('platform_id') ?? parsed.searchParams.get('platform_ids');
      const collectionFilterRaw = parsed.searchParams.get('collection_id');
      const searchTerm = parsed.searchParams.get('search_term')?.trim().toLowerCase() ?? '';
      const limit = Math.max(1, Number.parseInt(parsed.searchParams.get('limit') || '50', 10));
      const offset = Math.max(0, Number.parseInt(parsed.searchParams.get('offset') || '0', 10));

      let filtered = [...roms];
      if (platformFilterRaw) {
        const pid = Number.parseInt(platformFilterRaw, 10);
        filtered = filtered.filter((r) => r.platform_id === pid);
      }
      if (collectionFilterRaw) {
        const cid = Number.parseInt(collectionFilterRaw, 10);
        const col = collections.find((c) => c.id === cid);
        const allowedIds = new Set(col?.rom_ids ?? []);
        filtered = filtered.filter((r) => allowedIds.has(r.id));
      }
      if (searchTerm) {
        filtered = filtered.filter(
          (r) =>
            r.name.toLowerCase().includes(searchTerm) ||
            r.fs_name.toLowerCase().includes(searchTerm),
        );
      }

      const paged = filtered.slice(offset, offset + limit);
      sendJson(res, 200, {
        items: paged,
        total: filtered.length,
        limit,
        offset,
      });
      return;
    }

    // 8. GET /api/roms/{id}
    const romDetailMatch = /^\/api\/roms\/(\d+)$/u.exec(parsed.pathname);
    if (method === 'GET' && romDetailMatch) {
      const id = Number.parseInt(romDetailMatch[1], 10);
      const found = roms.find((r) => r.id === id);
      if (!found) {
        sendJson(res, 404, { detail: `Rom ${id} not found` });
        return;
      }
      sendJson(res, 200, found);
      return;
    }

    // 9. Cover / screenshot assets on configured RomM origin
    if (method === 'GET' && parsed.pathname.startsWith('/assets/romm/resources/')) {
      res.writeHead(200, {
        'Content-Type': 'image/png',
        'Content-Length': String(SAMPLE_COVER_PNG.length),
        'Set-Cookie': 'romm_asset_cookie=must-strip',
      });
      res.end(SAMPLE_COVER_PNG);
      return;
    }

    sendJson(res, 404, { detail: 'Not found' });
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const address = server.address();
  if (!address || typeof address === 'string') {
    throw new Error('Failed to bind RomM wire test server.');
  }

  return {
    origin: `http://127.0.0.1:${address.port}`,
    username,
    password,
    accessToken,
    refreshToken,
    clientApiToken,
    coverBytes: SAMPLE_COVER_PNG,
    requestLog,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}
