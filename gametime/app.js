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
  let rosterFilter = 'active';

  function network() {
    $('network').textContent = navigator.onLine
      ? 'Online (device)'
      : 'Offline — live data unavailable';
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

  function element(tag, text, className) {
    const el = document.createElement(tag);

    if (text !== undefined) {
      el.textContent = text;
    }

    if (className) {
      el.className = className;
    }

    return el;
  }

  function line(text) {
    $('panel').append(element('p', text, 'record'));
  }

  function isCurrent(version, m) {
    return (
      version === panelVersion &&
      $('teams').value === m.team_id &&
      !$('home').hidden
    );
  }

  function canCoach(m) {
    return ['admin', 'coach'].includes(m.role);
  }

  function button(text, handler, secondary = false) {
    const b = element('button', text);
    b.type = 'button';

    if (secondary) {
      b.className = 'secondary';
    }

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
      const b = document.createElement('button');
      b.textContent = item;
      b.onclick = () => openPanel(item, m, b);
      $('nav').append(b);
    }

    openPanel('Overview', m, $('nav').firstChild);
  }

  async function refreshRoster(m, version, message = '') {
    if (!isCurrent(version, m)) return;

    const rosterButton = Array.from(
      $('nav').children
    ).find(b => b.textContent === 'Roster');

    if (rosterButton) {
      await openPanel('Roster', m, rosterButton, message);
    }
  }

  function playerEditor(m, version, player = null) {
    if (!isCurrent(version, m) || !canCoach(m)) return;

    const panel = $('panel');

    const oldEditor = document.getElementById('roster-editor');

    if (oldEditor) {
      oldEditor.remove();
    }

    const editor = document.createElement('section');
    editor.id = 'roster-editor';
    editor.style.margin = '16px 0';
    editor.style.padding = '14px';
    editor.style.border = '1px solid #555';
    editor.style.borderRadius = '12px';

    editor.append(
      element('h3', player ? 'Edit player' : 'Add player')
    );

    const form = document.createElement('form');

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
      feedback.textContent = 'Saving player…';

      try {
        await checked(
          db.rpc('save_roster_player', {
            p_team_id: m.team_id,
            p_first_name: firstName,
            p_last_name: last.input.value.trim(),
            p_jersey_number:
              jersey.input.value.trim() || null,
            p_player_id:
              player?.player_id || player?.id || null
          })
        );

        await refreshRoster(
          m,
          version,
          player
            ? 'Player updated successfully.'
            : 'Player added successfully.'
        );

      } catch (e) {
        if (isCurrent(version, m)) {
          feedback.textContent =
            'Unable to save player: ' + e.message;
        }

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

    const confirmed = window.confirm(
      active
        ? 'Restore ' + name + ' to the active roster?'
        : 'Archive ' + name +
          '? Historical game records will be retained.'
    );

    if (!confirmed) return;

    control.disabled = true;
    feedback.textContent = active
      ? 'Restoring player…'
      : 'Archiving player…';

    try {
      await checked(
        db.rpc('set_roster_player_active', {
          p_team_id: m.team_id,
          p_player_id: player.player_id || player.id,
          p_active: active
        })
      );

      await refreshRoster(
        m,
        version,
        active
          ? 'Player restored successfully.'
          : 'Player archived successfully.'
      );

    } catch (e) {
      if (isCurrent(version, m)) {
        feedback.textContent =
          'Unable to update player: ' + e.message;
      }

    } finally {
      control.disabled = false;
    }
  }

  async function renderRoster(m, version, message) {
    if (!canCoach(m)) {
      line('Coach authorization required.');
      return;
    }

    const result = await checked(
      db.rpc('get_coach_roster', {
        p_team_id: m.team_id,
        p_include_archived: true
      })
    );

    if (!isCurrent(version, m)) return;

    const players = Array.isArray(result)
      ? result
      : result?.players || result?.roster;

    if (!Array.isArray(players)) {
      throw new Error(
        'Unexpected roster response format.'
      );
    }

    const validPlayers = players.every(p =>
      (p.player_id || p.id) &&
      typeof p.first_name === 'string' &&
      typeof p.active === 'boolean'
    );

    if (!validPlayers) {
      throw new Error(
        'Unexpected player record format.'
      );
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

    const counts = document.createElement('div');

    counts.style.display = 'grid';
    counts.style.gridTemplateColumns = 'repeat(3, 1fr)';
    counts.style.gap = '8px';
    counts.style.margin = '12px 0';

    for (const [label, count] of [
      ['Active', activePlayers.length],
      ['Archived', archivedPlayers.length],
      ['Total', players.length]
    ]) {
      const box = document.createElement('div');

      box.style.textAlign = 'center';
      box.style.padding = '12px 4px';
      box.style.border = '1px solid #555';
      box.style.borderRadius = '10px';

      const number = element('strong', String(count));
      number.style.display = 'block';
      number.style.fontSize = '24px';

      box.append(
        number,
        element('small', label)
      );

      counts.append(box);
    }

    panel.append(counts);

    panel.append(
      button(
        '+ Add player',
        () => playerEditor(m, version)
      )
    );

    const filters = document.createElement('div');

    filters.style.display = 'grid';
    filters.style.gridTemplateColumns = 'repeat(3, 1fr)';
    filters.style.gap = '6px';
    filters.style.margin = '12px 0';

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
          await refreshRoster(m, version);
        },
        rosterFilter !== key
      );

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
          : 'No players yet. Add a player to begin.'
      );

      return;
    }

    for (const player of sortedPlayers) {
      const card = document.createElement('div');

      card.style.border = '1px solid #444';
      card.style.borderRadius = '10px';
      card.style.padding = '12px';
      card.style.margin = '10px 0';

      const name = [
        player.first_name,
        player.last_name
      ].filter(Boolean).join(' ');

      const heading = element(
        'strong',
        (player.jersey_number != null &&
         player.jersey_number !== ''
          ? '#' + player.jersey_number + ' · '
          : '') + name
      );

      const playerStatus = element(
        'p',
        player.active ? 'Active' : 'Archived'
      );

      playerStatus.style.margin = '6px 0';
      playerStatus.style.color =
        player.active ? '#86efac' : '#a1a1aa';

      const actions = document.createElement('div');

      actions.style.display = 'grid';
      actions.style.gridTemplateColumns = '1fr 1fr';
      actions.style.gap = '8px';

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

      card.append(
        heading,
        playerStatus,
        actions
      );

      panel.append(card);
    }
  }

  async function renderGames(m, version, message) {
    const coach = canCoach(m);

    const rpc = (name, args) =>
      checked(db.rpc(name, args));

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

    const refresh = msg => {
      if (isCurrent(version, m)) {
        return openPanel(
          'Games',
          m,
          Array.from($('nav').children)
            .find(b => b.textContent === 'Games'),
          msg
        );
      }
    };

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
      const r =
        rules?.rules ||
        rules?.game_rules ||
        rules;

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
      const card = element('section');

      card.style.cssText =
        'border:1px solid #555;' +
        'border-radius:12px;' +
        'padding:12px;' +
        'margin:12px 0';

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
              {
                p_game_id: game.game_id
              }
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

              detail.append(
                element('h3', 'Attendance')
              );

              if (!players.length) {
                detail.append(
                  element('p', 'No registered players.')
                );
              }

              for (const p of players) {
                const label = element('label');
                const cb = element('input');

                cb.type = 'checkbox';
                cb.checked = p.availability === 'present';
                cb.style.width = 'auto';

                label.append(
                  cb,
                  document.createTextNode(
                    ' ' +
                    (
                      p.jersey_number_snapshot == null
                        ? ''
                        : '#' +
                          p.jersey_number_snapshot +
                          ' · '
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

                    msg.textContent = ' Saved';

                  } catch (e) {
                    cb.checked = !desired;
                    msg.textContent = ' ' + e.message;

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

              if (
                s.season_id &&
                !Array.from(select.options)
                  .some(o => o.value === s.season_id)
              ) {
                const o = element(
                  'option',
                  'Current archived season'
                );

                o.value = s.season_id;
                select.append(o);
              }

              select.value = s.season_id || '';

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

  async function openPanel(item, m, b, message = '') {
    const version = ++panelVersion;

    for (const el of $('nav').children) {
      el.setAttribute('aria-current', String(el === b));
    }

    $('panel').replaceChildren();

    const h = element('h2', item);
    $('panel').append(h);

    if (item === 'Overview') {
      line(m.name + ' · ' + m.role);
      line('Roster management is enabled.');
      line('Live game controls are not enabled yet.');
      return;
    }

    try {
      if (item === 'Roster') {
        await renderRoster(m, version, message);
        return;
      }

      if (item === 'Games') {
        await renderGames(m, version, message);
        return;
      }

      if (item === 'Seasons') {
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

        if (!isCurrent(version, m)) return;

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
      'Phase 11C.5 · Game management';
  }

  initialize();

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker
      .register('./sw.js')
      .catch(() => {});
  }

})();
