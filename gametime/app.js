(function () {
  'use strict';

  const $ = id => document.getElementById(id);
  const status = s => {
    $('status').textContent = s;
  };

  const SUPABASE_URL = 'https://dxgskzqanrhxofattuxg.supabase.co';
  const SUPABASE_KEY = 'sb_publishable_0ZZ8PrO5MOkhYZ5H2bLwaw_i83CcOJE';

  let db;
  let memberships = [];
  let generation = 0;
  let panelVersion = 0;

  function network() {
    $('network').textContent = navigator.onLine
      ? 'Online (device)'
      : 'Offline — live data unavailable';
  }

  window.addEventListener('online', network);
  window.addEventListener('offline', network);
  network();

  function clear() {
    memberships = [];
    $('teams').replaceChildren();
    $('nav').replaceChildren();
    $('panel').replaceChildren();
    $('welcome').textContent = '';
    $('role').textContent = '';
    $('home').hidden = true;
  }

  async function checked(query) {
    const { data, error } = await query;
    if (error) throw error;
    return data;
  }

  function line(text) {
    const p = document.createElement('p');
    p.className = 'record';
    p.textContent = text;
    $('panel').append(p);
  }

  async function load(session) {
    const token = ++generation;

    clear();
    $('login').hidden = !!session;

    if (!session) {
      status('Sign in to access your team.');
      return;
    }

    status('Loading authorized teams…');

    try {
      const [profile, roles] = await Promise.all([
        checked(
          db.from('profiles')
            .select('display_name,public_display_name')
            .eq('id', session.user.id)
            .maybeSingle()
        ),
        checked(
          db.from('team_members')
            .select('team_id,role')
            .eq('user_id', session.user.id)
            .eq('active', true)
        )
      ]);

      const teams = roles.length
        ? await checked(
            db.from('teams')
              .select('id,name')
              .in('id', roles.map(r => r.team_id))
          )
        : [];

      if (token !== generation) return;

      memberships = roles.map(r => ({
        ...r,
        name: teams.find(t => t.id === r.team_id)?.name
      })).filter(r => r.name);

      $('welcome').textContent =
        profile?.public_display_name ||
        profile?.display_name ||
        'Welcome';

      for (const m of memberships) {
        const o = document.createElement('option');
        o.value = m.team_id;
        o.textContent = m.name;
        $('teams').append(o);
      }

      $('home').hidden = false;

      status(
        memberships.length
          ? 'Signed in.'
          : 'No active team membership. Contact your administrator.'
      );

      renderTeam();

    } catch (e) {
      if (token === generation) {
        status('Unable to load account: ' + e.message);
        $('home').hidden = false;
        $('welcome').textContent = 'Account';
      }
    }
  }

  function renderTeam() {
    const m = memberships.find(
      x => x.team_id === $('teams').value
    );

    $('nav').replaceChildren();
    $('panel').replaceChildren();
    $('role').textContent = m ? 'Access: ' + m.role : '';

    if (!m) return;

    const coach = ['admin', 'coach'].includes(m.role);

    const items = coach
      ? [
          'Overview',
          'Roster',
          'Games',
          'Seasons',
          'Game Day',
          'Rotation',
          'Reports'
        ]
      : [
          'Overview',
          'Games',
          'Seasons',
          'Reports'
        ];

    for (const item of items) {
      const b = document.createElement('button');
      b.textContent = item;
      b.onclick = () => openPanel(item, m, b);
      $('nav').append(b);
    }

    openPanel('Overview', m, $('nav').firstChild);
  }

  async function openPanel(item, m, b) {
    const version = ++panelVersion;

    for (const el of $('nav').children) {
      el.setAttribute('aria-current', String(el === b));
    }

    $('panel').replaceChildren();

    const h = document.createElement('h2');
    h.textContent = item;
    $('panel').append(h);

    if (item === 'Overview') {
      line(m.name + ' · ' + m.role);
      line('Foundation preview. Live game controls are not enabled yet.');
      return;
    }

    try {
      if (item === 'Games' || item === 'Seasons') {

        const result = await checked(
          item === 'Games'
            ? db.rpc('get_viewer_team_games', {
                p_team_id: m.team_id
              })
            : db.rpc('get_team_seasons', {
                p_team_id: m.team_id,
                p_include_archived: false
              })
        );

        if (
          version !== panelVersion ||
          $('teams').value !== m.team_id ||
          $('home').hidden
        ) return;

        const rows =
          result[item === 'Games' ? 'games' : 'seasons'] || [];

        if (!rows.length) {
          line('No records yet.');
        }

        for (const r of rows) {
          line(
            item === 'Games'
              ? (r.opponent || 'Game') + ' · ' + r.status
              : r.name || r.season_name || 'Season'
          );
        }

      } else {
        line('Available in a later development phase.');
      }

    } catch (e) {
      if (version === panelVersion && !$('home').hidden) {
        line('Unable to load: ' + e.message);
      }
    }
  }

  $('teams').onchange = renderTeam;

  $('form').onsubmit = async e => {
    e.preventDefault();

    const b = e.target.querySelector('button');
    b.disabled = true;

    status('Signing in…');

    try {
      await checked(
        db.auth.signInWithPassword({
          email: $('email').value.trim(),
          password: $('password').value
        })
      );

    } catch (e) {
      status(e.message);

    } finally {
      $('password').value = '';
      b.disabled = false;
    }
  };

  $('logout').onclick = async () => {
    try {
      await checked(db.auth.signOut());
    } catch (e) {
      status('Sign-out failed: ' + e.message);
    }
  };

  async function initialize() {
    try {
      if (!window.supabase) {
        throw new Error(
          'Authentication library unavailable. Reload on a working connection.'
        );
      }

      db = window.supabase.createClient(
        SUPABASE_URL,
        SUPABASE_KEY
      );

      let received = false;

      db.auth.onAuthStateChange((event, session) => {
        received = true;
        setTimeout(() => load(session), 0);
      });

      setTimeout(() => {
        if (!received) {
          status(
            'Authentication initialization timed out. Reload to retry.'
          );
        }
      }, 12000);

    } catch (e) {
      status(
        'Authentication startup failed: ' +
        (e.message || String(e))
      );
    }
  }

  initialize();

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker
      .register('./sw.js')
      .catch(() => {});
  }

})();
