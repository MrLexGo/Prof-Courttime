(function () {
  'use strict';

  const $ = id => document.getElementById(id);
  const status = s => $('status').textContent = s;

  const SUPABASE_URL = 'https://dxgskzqanrhxofattuxg.supabase.co';
  const SUPABASE_KEY = 'sb_publishable_0ZZ8PrO5MOkhYZ5H2bLwaw_i83CcOJE';

  let db;
  let memberships = [];
  let generation = 0;
  let panelVersion = 0;
  let rosterFilter = 'active';

  function network() {
    $('network').textContent = navigator.onLine
      ? 'Online (device)'
      : 'Offline - live data unavailable';
  }

  window.addEventListener('online', network);
  window.addEventListener('offline', network);
  network();

  function clear() {
    panelVersion++;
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

  function rpc(name, args) {
    return checked(db.rpc(name, args));
  }

  function element(tag, text, className) {
    const el = document.createElement(tag);
    if (text !== undefined) el.textContent = text;
    if (className) el.className = className;
    return el;
  }

  function line(text) {
    $('panel').append(element('p', text, 'record'));
  }

  function isCurrent(version, m) {
    return version === panelVersion &&
      $('teams').value === m.team_id &&
      !$('home').hidden;
  }

  function canCoach(m) {
    return ['admin', 'coach'].includes(m.role);
  }

  function button(text, handler, secondary = false) {
    const b = element('button', text);
    b.type = 'button';
    if (secondary) b.className = 'secondary';
    b.onclick = handler;
    return b;
  }

  function field(labelText, value, required = false) {
    const label = element('label', labelText);
    const input = document.createElement('input');
    input.type = 'text';
    input.value = value ?? '';
    input.required = required;
    input.autocomplete = 'off';
    label.append(input);
    return { label, input };
  }

  function section() {
    const el = element('section');
    el.style.cssText =
      'border:1px solid #555;' +
      'border-radius:12px;' +
      'padding:12px;' +
      'margin:12px 0';
    return el;
  }

  async function load(session) {
    const token = ++generation;
    clear();
    $('login').hidden = !!session;

    if (!session) {
      status('Sign in to access your team.');
      return;
    }

    status('Loading authorized teams...');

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
        const o = element('option', m.name);
        o.value = m.team_id;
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
    panelVersion++;
    rosterFilter = 'active';

    const m = memberships.find(
      x => x.team_id === $('teams').value
    );

    $('nav').replaceChildren();
    $('panel').replaceChildren();
    $('role').textContent = m ? 'Access: ' + m.role : '';

    if (!m) return;

    const items = canCoach(m)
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
      const b = element('button', item);
      b.onclick = () => openPanel(item, m, b);
      $('nav').append(b);
    }

    openPanel('Overview', m, $('nav').firstChild);
  }

  async function refreshPanel(item, m, version, message = '') {
    if (!isCurrent(version, m)) return;

    const navButton = Array.from(
      $('nav').children
    ).find(b => b.textContent === item);

    if (navButton) {
      await openPanel(item, m, navButton, message);
    }
  }

  function playerEditor(m, version, player = null) {
    if (!isCurrent(version, m) || !canCoach(m)) return;

    const panel = $('panel');
    $('roster-editor')?.remove();

    const editor = section();
    editor.id = 'roster-editor';

    editor.append(
      element('h3', player ? 'Edit player' : 'Add player')
    );

    const form = element('form');

    const first = field(
      'First name',
      player?.first_name,
      true
    );

    const last = field(
      'Last name',
      player?.last_name
    );

    const jersey = field(
      'Jersey number',
      player?.jersey_number
    );

    const save = element(
      'button',
      player ? 'Save changes' : 'Add player'
    );

    save.type = 'submit';

    const cancel = button(
      'Cancel',
      () => editor.remove(),
      true
    );

    const feedback = element('p', '');
    feedback.setAttribute('role', 'status');

    form.append(
      first.label,
      last.label,
      jersey.label,
      save,
      cancel,
      feedback
    );

    editor.append(form);

    panel.insertBefore(
      editor,
      panel.children[1] || null
    );

    first.input.focus();

    form.onsubmit = async e => {
      e.preventDefault();

      if (!isCurrent(version, m)) return;

      if (!navigator.onLine) {
        feedback.textContent = 'Reconnect before saving.';
        return;
      }

      const firstName = first.input.value.trim();

      if (!firstName) {
        feedback.textContent = 'First name is required.';
        return;
      }

      save.disabled = true;
      cancel.disabled = true;
      feedback.textContent = 'Saving player...';

      try {
        await rpc('save_roster_player', {
          p_team_id: m.team_id,
          p_first_name: firstName,
          p_last_name: last.input.value.trim(),
          p_jersey_number:
            jersey.input.value.trim() || null,
          p_player_id:
            player?.player_id || player?.id || null
        });

        await refreshPanel(
          'Roster',
          m,
          version,
          player
            ? 'Player updated successfully.'
            : 'Player added successfully.'
        );

      } catch (e) {
        feedback.textContent =
          'Unable to save player: ' + e.message;

      } finally {
        save.disabled = false;
        cancel.disabled = false;
      }
    };
  }

  async function changePlayerStatus(
    m,
    version,
    player,
    active,
    control,
    feedback
  ) {
    if (!isCurrent(version, m) || !canCoach(m)) return;

    if (!navigator.onLine) {
      feedback.textContent = 'Reconnect before saving.';
      return;
    }

    const name = [
      player.first_name,
      player.last_name
    ].filter(Boolean).join(' ');

    if (!window.confirm(
      active
        ? 'Restore ' + name + ' to the active roster?'
        : 'Archive ' + name +
          '? Historical game records will be retained.'
    )) return;

    control.disabled = true;

    feedback.textContent = active
      ? 'Restoring player...'
      : 'Archiving player...';

    try {
      await rpc('set_roster_player_active', {
        p_team_id: m.team_id,
        p_player_id: player.player_id || player.id,
        p_active: active
      });

      await refreshPanel(
        'Roster',
        m,
        version,
        active
          ? 'Player restored successfully.'
          : 'Player archived successfully.'
      );

    } catch (e) {
      feedback.textContent =
        'Unable to update player: ' + e.message;

    } finally {
      control.disabled = false;
    }
  }

  async function renderRoster(m, version, message) {
    if (!canCoach(m)) {
      line('Coach authorization required.');
      return;
    }

    const result = await rpc('get_coach_roster', {
      p_team_id: m.team_id,
      p_include_archived: true
    });

    if (!isCurrent(version, m)) return;

    const players = Array.isArray(result)
      ? result
      : result?.players || result?.roster;

    if (!Array.isArray(players)) {
      throw new Error('Unexpected roster response format.');
    }

    const activePlayers = players.filter(
      p => p.active === true
    );

    const archivedPlayers = players.filter(
      p => p.active === false
    );

    const panel = $('panel');
    const feedback = element('p', message || '');

    feedback.setAttribute('role', 'status');
    panel.append(feedback);

    const counts = element('div');

    counts.style.cssText =
      'display:grid;' +
      'grid-template-columns:repeat(3,1fr);' +
      'gap:8px;margin:12px 0';

    for (const [label, count] of [
      ['Active', activePlayers.length],
      ['Archived', archivedPlayers.length],
      ['Total', players.length]
    ]) {
      const box = element('div');

      box.style.cssText =
        'text-align:center;padding:12px 4px;' +
        'border:1px solid #555;border-radius:10px';

      const number = element('strong', String(count));

      number.style.display = 'block';
      number.style.fontSize = '24px';

      box.append(number, element('small', label));
      counts.append(box);
    }

    panel.append(counts);

    panel.append(
      button('+ Add player', () => playerEditor(m, version))
    );

    const filters = element('div');

    filters.style.cssText =
      'display:grid;' +
      'grid-template-columns:repeat(3,minmax(0,1fr));' +
      'gap:6px;margin:12px 0';

    for (const [key, label] of [
      ['active', 'Active'],
      ['archived', 'Archived'],
      ['all', 'All']
    ]) {
      const b = button(
        label,
        async () => {
          if (!isCurrent(version, m)) return;
          rosterFilter = key;
          await refreshPanel('Roster', m, version);
        },
        rosterFilter !== key
      );

      b.style.width = '100%';

      b.setAttribute(
        'aria-pressed',
        String(rosterFilter === key)
      );

      filters.append(b);
    }

    panel.append(filters);

    const visiblePlayers =
      rosterFilter === 'active'
        ? activePlayers
        : rosterFilter === 'archived'
          ? archivedPlayers
          : players;

    const sortedPlayers = [...visiblePlayers].sort(
      (a, b) =>
        String(a.last_name || '').localeCompare(
          String(b.last_name || '')
        ) ||
        String(a.first_name || '').localeCompare(
          String(b.first_name || '')
        )
    );

    if (!sortedPlayers.length) {
      line(
        rosterFilter === 'archived'
          ? 'No archived players.'
          : rosterFilter === 'active'
            ? 'No active players.'
            : 'No players yet.'
      );

      return;
    }

    for (const player of sortedPlayers) {
      const card = section();

      const name = [
        player.first_name,
        player.last_name
      ].filter(Boolean).join(' ');

      const heading = element(
        'strong',
        (
          player.jersey_number != null &&
          player.jersey_number !== ''
            ? '#' + player.jersey_number + ' - '
            : ''
        ) + name
      );

      const playerStatus = element(
        'p',
        player.active ? 'Active' : 'Archived'
      );

      playerStatus.style.color =
        player.active ? '#86efac' : '#a1a1aa';

      const actions = element('div');

      actions.style.cssText =
        'display:grid;grid-template-columns:1fr 1fr;gap:8px';

      const edit = button(
        'Edit',
        () => playerEditor(m, version, player),
        true
      );

      const toggle = button(
        player.active ? 'Archive' : 'Restore',
        () => changePlayerStatus(
          m,
          version,
          player,
          !player.active,
          toggle,
          feedback
        ),
        true
      );

      actions.append(edit, toggle);
      card.append(heading, playerStatus, actions);
      panel.append(card);
    }
  }

  async function renderGames(m, version, message) {
    const coach = canCoach(m);

    const [result, seasons, rules] = await Promise.all([
      rpc('get_viewer_team_games', {
        p_team_id: m.team_id
      }),
      coach
        ? rpc('get_team_seasons', {
            p_team_id: m.team_id,
            p_include_archived: false
          })
        : null,
      coach
        ? rpc('get_coach_game_rules', {
            p_team_id: m.team_id
          })
        : null
    ]);

    if (!isCurrent(version, m)) return;

    const panel = $('panel');
    const feedback = element('p', message || '');

    feedback.setAttribute('role', 'status');
    panel.append(feedback);

    const refresh = msg =>
      refreshPanel('Games', m, version, msg);

    function minimumForm(
      parent,
      label,
      seconds,
      saveFn,
      max
    ) {
      const form = element('form');

      const f = field(
        label,
        seconds == null ? '' : seconds / 60,
        true
      );

      f.input.type = 'number';
      f.input.min = '0';
      f.input.step = '1';

      if (Number.isFinite(max)) {
        f.input.max = String(max / 60);
      }

      const save = element('button', 'Save minimum');
      save.type = 'submit';

      const msg = element('p', '');
      msg.setAttribute('role', 'status');

      form.append(f.label, save, msg);
      parent.append(form);

      form.onsubmit = async e => {
        e.preventDefault();

        if (!isCurrent(version, m)) return;

        const n = Number(f.input.value);

        if (
          !f.input.value ||
          !Number.isInteger(n) ||
          n < 0
        ) {
          msg.textContent = 'Enter whole minutes.';
          return;
        }

        save.disabled = true;

        try {
          await saveFn(n * 60);
          await refresh('Minimum saved successfully.');

        } catch (e) {
          msg.textContent = e.message;

        } finally {
          save.disabled = false;
        }
      };
    }

    if (coach) {
      const r = rules?.rules || rules?.game_rules || rules;

      minimumForm(
        panel,
        'Team default minimum (minutes)',
        r?.minimum_play_seconds,
        seconds => rpc('set_team_minimum_play_time', {
          p_team_id: m.team_id,
          p_minimum_seconds: seconds
        }),
        r?.periods * r?.period_seconds
      );

      const form = element('form');

      const opponent = field('Opponent', '', true);
      const date = field('Game date and time', '');
      const location = field('Location', '');

      date.input.type = 'datetime-local';

      const save = element('button', 'Create game');
      save.type = 'submit';

      form.append(
        element('h3', 'Schedule a game'),
        opponent.label,
        date.label,
        location.label,
        save
      );

      panel.append(form);

      form.onsubmit = async e => {
        e.preventDefault();

        if (!isCurrent(version, m)) return;

        save.disabled = true;

        try {
          await rpc('create_team_game', {
            p_team_id: m.team_id,
            p_opponent: opponent.input.value.trim(),
            p_scheduled_at: date.input.value
              ? new Date(date.input.value).toISOString()
              : null,
            p_location:
              location.input.value.trim() || null,
            p_is_simulation: false
          });

          await refresh(
            'Game created. Open its settings to confirm attendance and minimum.'
          );

        } catch (e) {
          feedback.textContent =
            'Unable to create game: ' + e.message;

        } finally {
          save.disabled = false;
        }
      };
    }

    if (!Array.isArray(result?.games)) {
      throw new Error('Unexpected games response.');
    }

    if (!result.games.length) {
      line('No games yet.');
    }

    for (const game of result.games) {
      const card = section();

      const state = game.game_status || game.status;

      card.append(
        element('h3', game.opponent || 'Game'),
        element('p', state || 'Unknown status')
      );

      if (game.scheduled_at) {
        card.append(
          element(
            'p',
            new Date(game.scheduled_at).toLocaleString()
          )
        );
      }

      if (game.location) {
        card.append(element('p', game.location));
      }

      panel.append(card);

      if (!coach) continue;

      const detail = element('div');

      const open = button(
        'Game settings',
        async () => {
          if (!isCurrent(version, m)) return;

          if (detail.childNodes.length) {
            detail.replaceChildren();
            return;
          }

          open.disabled = true;

          try {
            const settings = await rpc(
              'get_coach_game_settings',
              { p_game_id: game.game_id }
            );

            if (!isCurrent(version, m)) return;

            const s =
              settings?.game ||
              settings?.settings ||
              settings;

            detail.append(
              element(
                'p',
                'Minimum: ' +
                (
                  s.minimum_play_seconds == null
                    ? 'Unavailable'
                    : s.minimum_play_seconds / 60 +
                      ' minutes'
                )
              )
            );

            if (state === 'scheduled') {
              minimumForm(
                detail,
                'Game minimum (minutes)',
                s.minimum_play_seconds,
                seconds => rpc(
                  'set_game_minimum_play_time',
                  {
                    p_game_id: game.game_id,
                    p_minimum_seconds: seconds
                  }
                ),
                s.periods * s.period_seconds
              );

              const players = await checked(
                db.from('game_players')
                  .select(
                    'player_id,' +
                    'display_name_snapshot,' +
                    'jersey_number_snapshot,' +
                    'availability'
                  )
                  .eq('game_id', game.game_id)
              );

              if (!isCurrent(version, m)) return;

              detail.append(element('h3', 'Attendance'));

              if (!players.length) {
                detail.append(
                  element('p', 'No registered players.')
                );
              }

              for (const p of players) {
                const label = element('label');
                const cb = element('input');

                label.style.cssText =
                  'display:flex;align-items:center;gap:10px';

                cb.type = 'checkbox';
                cb.checked = p.availability === 'present';
                cb.style.width = 'auto';

                label.append(
                  cb,
                  document.createTextNode(
                    (
                      p.jersey_number_snapshot == null
                        ? ''
                        : '#' +
                          p.jersey_number_snapshot +
                          ' - '
                    ) +
                    p.display_name_snapshot
                  )
                );

                const msg = element('small', '');

                label.append(msg);
                detail.append(label);

                cb.onchange = async () => {
                  const desired = cb.checked;
                  cb.disabled = true;

                  try {
                    await rpc('set_game_attendance', {
                      p_game_id: game.game_id,
                      p_player_id: p.player_id,
                      p_present: desired
                    });

                    msg.textContent = 'Saved';

                  } catch (e) {
                    cb.checked = !desired;
                    msg.textContent = e.message;

                  } finally {
                    cb.disabled = false;
                  }
                };
              }
            }

            if (['scheduled', 'completed'].includes(state)) {
              const select = element('select');
              const empty = element('option', 'No season');

              empty.value = '';
              select.append(empty);

              for (const season of seasons?.seasons || []) {
                const o = element('option', season.name);
                o.value = season.season_id;
                select.append(o);
              }

              const currentSeason =
                s.season_id || game.season_id || '';

              if (
                currentSeason &&
                !Array.from(select.options)
                  .some(o => o.value === currentSeason)
              ) {
                const o = element(
                  'option',
                  'Current archived season'
                );

                o.value = currentSeason;
                select.append(o);
              }

              select.value = currentSeason;

              const label = element(
                'label',
                'Season assignment'
              );

              label.append(select);
              detail.append(label);

              const assign = button(
                'Save season assignment',
                async () => {
                  assign.disabled = true;

                  try {
                    await rpc('assign_game_to_season', {
                      p_game_id: game.game_id,
                      p_season_id: select.value || null
                    });

                    await refresh(
                      'Season assignment saved.'
                    );

                  } catch (e) {
                    feedback.textContent = e.message;

                  } finally {
                    assign.disabled = false;
                  }
                }
              );

              detail.append(assign);
            }

          } catch (e) {
            detail.append(
              element(
                'p',
                'Unable to load settings: ' + e.message
              )
            );

          } finally {
            open.disabled = false;
          }
        },
        true
      );

      card.append(open, detail);
    }
  }

  async function renderGameDay(m, version) {
    if (!canCoach(m)) return;

    const games = await rpc(
      'get_coach_team_games',
      {
        p_team_id: m.team_id,
        p_include_simulations: true
      }
    );

    if (!isCurrent(version, m)) return;

    const panel = $('panel');
    const select = element('select');

    const placeholder = element('option', 'Choose game');

    placeholder.value = '';
    select.append(placeholder);

    const gameList = games.games || [];

    for (const g of gameList) {
      const state = g.game_status || g.status;

      if (![
        'scheduled',
        'in_progress',
        'halftime',
        'completed'
      ].includes(state)) continue;

      const o = element(
        'option',
        (g.is_simulation ? '[PRACTICE] ' : '[OFFICIAL] ') +
        g.opponent + ' - ' + state
      );

      o.value = g.game_id;
      select.append(o);
    }

    const body = element('div');
    const feedback = element('p', '');

    feedback.setAttribute('role', 'status');

    const correctionHost = element('div');
panel.append(select, feedback, body, correctionHost);
let correctionPanel = null;
let correctionKey = '';panel.append(select, feedback, body);

    let game = '';
    let session = null;
    let busy = false;
    let refreshing = false;
    let d = null;
    let timer = null;
    let lastBeat = 0;
    let epoch = 0;

    const chosen = new Set();
    const outgoing = new Set();
    const incoming = new Set();

    const current = () => isCurrent(version, m);

    const selectedGame = () =>
      gameList.find(g => g.game_id === game);

    const args = () => ({
      p_game_id: game,
      p_session_id: session,
      p_expected_revision: d.command_revision
    });

    const fmt = s => {
      const seconds = Math.max(0, Number(s) || 0);

      return (
        Math.floor(seconds / 60) +
        ':' +
        String(Math.floor(seconds % 60)).padStart(2, '0')
      );
    };

    const release = async () => {
      const g = game;
      const s = session;

      session = null;

      if (s) {
        try {
          await rpc('release_game_operator', {
            p_game_id: g,
            p_session_id: s
          });
        } catch (e) {
          // Operator lease will expire.
        }
      }
    };

    async function refresh() {
      const token = epoch;
      const g = game;

      if (!g) return;

      const data = await rpc(
        'get_coach_rotation_dashboard',
        { p_game_id: g }
      );

      if (!current() || token !== epoch) return;

            d = data;
      draw();
      syncCorrections();
    }

    function syncCorrections() {
      const enabled = d && [
        'in_progress',
        'halftime',
        'completed'
      ].includes(d.game_status);

      const key = enabled
        ? game + ':' + d.game_status + ':' + (session || '')
        : '';

      if (key === correctionKey) return;

      correctionPanel?.destroy();
      correctionPanel = null;
      correctionHost.replaceChildren();
      correctionKey = key;

      if (!enabled) return;

      if (!window.GametimeCorrections) {
        correctionHost.append(
          element(
            'p',
            'Correction module unavailable. Reload the app.'
          )
        );
        return;
      }

      const mountedGame = game;
      const mountedEpoch = epoch;

      correctionPanel = window.GametimeCorrections.mount({
        container: correctionHost,
        gameId: mountedGame,

        getSession: () => session,

        isCurrent: () =>
          current() &&
          epoch === mountedEpoch &&
          game === mountedGame,

        rpc: async (name, parameters) => {
          if (
            name === 'get_coach_game_correction_history'
          ) {
            return rpc(name, parameters);
          }

          if (busy || refreshing) {
            throw new Error(
              'Game controls are busy. Try again.'
            );
          }

          busy = true;
          select.disabled = true;
          body.inert = true;

          try {
            return await rpc(name, parameters);

          } finally {
            body.inert = false;
            select.disabled = false;
            busy = false;
          }
        },

        onChanged: async () => {
          chosen.clear();
          outgoing.clear();
          incoming.clear();

          await refresh();
        }
      });
    }

    async function act(fn) {
      if (busy || refreshing || !current()) return;

      if (!navigator.onLine) {
        feedback.textContent =
          'Offline. Reconnect before operating the game.';
        return;
      }

      busy = true;
      select.disabled = true;
      feedback.textContent = 'Working...';

      try {
        await fn();
        feedback.textContent = 'Saved.';
        await refresh();

      } catch (e) {
        feedback.textContent = e.message;

        try {
          await refresh();
        } catch (_) {}

      } finally {
        busy = false;
        select.disabled = false;
      }
    }

    function draw() {
      if (!d || !current()) return;

      body.replaceChildren();

      const state = d.game_status;
      const active = state === 'in_progress';
      const metadata = selectedGame();
      const practice = metadata?.is_simulation === true;

      const picking = [
        'scheduled',
        'halftime'
      ].includes(state);

      const scoreboard = section();

      scoreboard.style.textAlign = 'center';

      const gameBanner = element(
        'h3',
        practice ? 'PRACTICE GAME' : 'OFFICIAL GAME'
      );

      gameBanner.style.color =
        practice ? '#86efac' : '#fca5a5';

      scoreboard.append(
        gameBanner,
        element('p', metadata?.opponent || 'Game'),
        element(
          'h3',
          state.replaceAll('_', ' ') +
          ' - Half ' + d.period_number
        )
      );

      const clock = element(
        'h1',
        fmt(d.clock_remaining_seconds)
      );

      clock.style.cssText =
        'font-size:64px;line-height:1.1;' +
        'margin:12px 0;color:#ff9d19;' +
        'font-variant-numeric:tabular-nums';

      scoreboard.append(clock);

      scoreboard.append(
        element('p', d.clock_status || '')
      );

      const players = d.players || [];

      const eligible = players.filter(
        p => p.available_for_play
      );

      const met = eligible.filter(
        p => Number(p.needed_seconds) === 0
      ).length;

      scoreboard.append(
        element(
          'p',
          met + '/' + eligible.length +
          ' available players minimum met'
        )
      );

      body.append(scoreboard);

      if (d.collective_compliance_feasible === false) {
        const warning = element(
          'p',
          'Warning: minimum playing time may be impossible.'
        );

        warning.style.color = '#fca5a5';
        body.append(warning);
      }

      if (state === 'completed' || d.finalized) {
        body.append(element('h3', 'Final playing time'));

        for (const p of players) {
          body.append(
            element(
              'p',
              p.display_name + ' - ' +
              fmt(p.played_seconds)
            )
          );
        }

        return;
      }

      body.append(
        button(
          session
            ? 'Release controls'
            : 'Take game controls',
          () => act(async () => {
            if (session) {
              await release();
              return;
            }

            const r = await rpc(
              'acquire_game_operator',
              { p_game_id: game }
            );

            session = (
              Array.isArray(r) ? r[0] : r
            )?.session_id;

            if (!session) {
              throw new Error(
                'No operator session returned.'
              );
            }

            lastBeat = Date.now();
          })
        )
      );

      const command = (name, extra = {}) =>
        act(() => rpc(name, {
          ...args(),
          ...extra
        }));

      if (active && session) {
        const controls = element('div');

        controls.style.cssText =
          'display:grid;' +
          'grid-template-columns:1fr 1fr;' +
          'gap:8px;margin:12px 0';

        controls.append(
          button(
            d.clock_status === 'running'
              ? 'Timeout / Pause'
              : 'Resume',
            () => command(
              'control_game_clock',
              {
                p_action:
                  d.clock_status === 'running'
                    ? 'pause'
                    : 'resume'
              }
            )
          )
        );

        controls.append(
          button(
            'Sync clock',
            () => {
              const v = window.prompt(
                'Enter scoreboard time MM:SS',
                fmt(d.clock_remaining_seconds)
              );

              if (v === null) return;

              const match =
                /^(\d{1,2}):([0-5]\d)$/.exec(v);

              if (!match) {
                feedback.textContent = 'Use MM:SS.';
                return;
              }

              command('control_game_clock', {
                p_action: 'sync',
                p_remaining_seconds:
                  Number(match[1]) * 60 +
                  Number(match[2])
              });
            },
            true
          )
        );

        body.append(controls);

        if (Number(d.clock_remaining_seconds) === 0) {
          const finalPeriod =
            Number(d.period_number) >=
            Number(metadata?.periods || 2);

          body.append(
            button(
              finalPeriod ? 'Finish game' : 'End half',
              () => {
                if (!window.confirm(
                  finalPeriod
                    ? 'Confirm game completion?'
                    : 'Confirm end of half?'
                )) return;

                act(async () => {
                  const s = await rpc(
                    'get_coach_game_settings',
                    { p_game_id: game }
                  );

                  const settings =
                    s?.game || s?.settings || s;

                  const periods = Number(
                    settings.periods || metadata?.periods
                  );

                  if (!Number.isInteger(periods) || periods < 1) {
                    throw new Error(
                      'Unable to verify game period count.'
                    );
                  }

                  await rpc(
                    Number(d.period_number) >= periods
                      ? 'complete_game'
                      : 'end_game_period',
                    args()
                  );

                  chosen.clear();
                  outgoing.clear();
                  incoming.clear();
                });
              }
            )
          );
        }
      }

      const grid = element('div');

      grid.style.cssText =
        'display:grid;' +
        'grid-template-columns:repeat(2,minmax(0,1fr));' +
        'gap:8px;margin:12px 0';

      for (const on of [true, false]) {
        const col = element('div');

        col.append(
          element(
            'h3',
            picking
              ? on ? 'Selected' : 'Available'
              : on ? 'On court' : 'Bench'
          )
        );

        for (const p of players) {
          if (
            (
              picking
                ? chosen.has(p.player_id)
                : p.on_court
            ) !== on
          ) continue;

          const id = p.player_id;

          const set = picking
            ? chosen
            : on
              ? outgoing
              : incoming;

          const label =
            (
              p.jersey_number == null
                ? ''
                : '#' + p.jersey_number + ' '
            ) +
            p.display_name +
            ' - ' + fmt(p.played_seconds) +
            ' - Need ' + fmt(p.needed_seconds);

          const b = button(
            label,
            () => {
              if (busy || !session) return;

              if (set.has(id)) {
                set.delete(id);

              } else if (
                !picking ||
                chosen.size < d.players_on_court
              ) {
                set.add(id);
              }

              draw();
            },
            !set.has(id)
          );

          b.style.cssText =
            'width:100%;margin:4px 0;' +
            'white-space:normal;' +
            'min-height:58px';

          b.disabled =
            !session || !p.available_for_play;

          if (!p.available_for_play) {
            b.textContent += ' - Unavailable';
          }

          col.append(b);
        }

        grid.append(col);
      }

      body.append(grid);

      if (session && picking) {
        body.append(
          button(
            'Confirm starting ' +
              d.players_on_court +
              ' (' + chosen.size + ' selected)',
            () => {
              if (chosen.size !== d.players_on_court) {
                feedback.textContent =
                  'Select exactly ' +
                  d.players_on_court +
                  ' available players.';
                return;
              }

              if (state === 'scheduled' && !practice) {
                const confirmation = window.prompt(
                  'WARNING: This is an OFFICIAL game against ' +
                  (metadata?.opponent || 'your opponent') +
                  '. Type START to begin the official game.'
                );

                if (confirmation !== 'START') {
                  feedback.textContent =
                    'Official game start canceled.';
                  return;
                }
              } else {
                if (!window.confirm(
                  state === 'scheduled'
                    ? 'Start this practice game?'
                    : 'Start the next half with the selected lineup?'
                )) return;
              }

              act(async () => {
                await rpc(
                  state === 'scheduled'
                    ? 'start_game'
                    : 'start_next_period',
                  {
                    ...args(),
                    p_player_ids: [...chosen]
                  }
                );

                chosen.clear();
              });
            }
          )
        );
      }

      if (session && active) {
        body.append(
          button(
            'Substitute ' +
              outgoing.size + ' out / ' +
              incoming.size + ' in',
            () => {
              if (
                !outgoing.size ||
                outgoing.size !== incoming.size
              ) {
                feedback.textContent =
                  'Select equal numbers from court and bench.';
                return;
              }

              act(async () => {
                await rpc('substitute_players', {
                  ...args(),
                  p_outgoing_ids: [...outgoing],
                  p_incoming_ids: [...incoming]
                });

                outgoing.clear();
                incoming.clear();
              });
            }
          )
        );

        body.append(
          button(
            'Clear substitution selection',
            () => {
              outgoing.clear();
              incoming.clear();
              draw();
            },
            true
          )
        );
      }
    }

        select.onchange = async () => {
      epoch++;

      correctionPanel?.destroy();
      correctionPanel = null;
      correctionKey = '';
      correctionHost.replaceChildren();
      busy = true;
      select.disabled = true;

      await release();

      game = select.value;
      d = null;

      chosen.clear();
      outgoing.clear();
      incoming.clear();

      body.replaceChildren();
      feedback.textContent = '';

      try {
        if (game) await refresh();

      } catch (e) {
        feedback.textContent = e.message;

      } finally {
        busy = false;
        select.disabled = false;
      }
    };

    timer = setInterval(async () => {
      if (!current()) {
        clearInterval(timer);
        await release();
        return;
      }

      if (!game || busy || refreshing) return;

      refreshing = true;

      try {
        if (
          session &&
          Date.now() - lastBeat > 25000
        ) {
          await rpc('heartbeat_game_operator', {
            p_game_id: game,
            p_session_id: session
          });

          lastBeat = Date.now();
        }

        await refresh();

      } catch (e) {
        feedback.textContent =
          'Refresh failed: ' + e.message;

        if (/session|operator/i.test(e.message)) {
          session = null;
          if (d) draw();
        }

      } finally {
        refreshing = false;
      }

    }, 1500);
  }

  async function openPanel(item, m, b, message = '') {
    const version = ++panelVersion;

    for (const el of $('nav').children) {
      el.setAttribute(
        'aria-current',
        String(el === b)
      );
    }

    $('panel').replaceChildren();

    $('panel').append(element('h2', item));

    if (item === 'Overview') {
      line(m.name + ' - ' + m.role);

      if (canCoach(m)) {
        line('Roster management is enabled.');
        line('Game management is enabled.');
        line('Live Game Day controls are available.');
        line('Practice games are available for testing.');
      } else {
        line('Welcome to your team dashboard.');
      }

      return;
    }

    try {
      if (item === 'Game Day') {
        await renderGameDay(m, version);
        return;
      }

      if (item === 'Roster') {
        await renderRoster(m, version, message);
        return;
      }

      if (item === 'Games') {
        await renderGames(m, version, message);
        return;
      }

      if (item === 'Seasons') {
        const result = await rpc(
          'get_team_seasons',
          {
            p_team_id: m.team_id,
            p_include_archived: false
          }
        );

        if (!isCurrent(version, m)) return;

        const rows = result.seasons || [];

        if (!rows.length) {
          line('No records yet.');
        }

        for (const r of rows) {
          line(r.name || r.season_name || 'Season');
        }

        return;
      }

      line('Available in a later development phase.');

    } catch (e) {
      if (isCurrent(version, m)) {
        line('Unable to load: ' + e.message);
      }
    }
  }

  $('teams').onchange = renderTeam;

  $('form').onsubmit = async e => {
    e.preventDefault();

    const b = e.target.querySelector('button');
    b.disabled = true;

    status('Signing in...');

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

        if (event === 'TOKEN_REFRESHED') return;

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

  const footer = document.querySelector('footer');

  if (footer) {
    footer.textContent =
      'Phase 11D.7D-2B - Historical Corrections';
  }

  initialize();

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker
      .register('./sw.js')
      .catch(() => {});
  }

})();
