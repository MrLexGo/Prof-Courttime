
(function () {
  'use strict';

  function el(tag, text) {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function btn(text, handler) {
    const node = el('button', text);
    node.type = 'button';
    node.className = 'secondary';
    node.onclick = handler;
    return node;
  }

  function formatTime(value) {
    const seconds = Math.max(0, Number(value) || 0);
    return Math.floor(seconds / 60) + ':' +
      String(seconds % 60).padStart(2, '0');
  }

  function parseTime(value) {
    const match = /^(\d{1,3}):([0-5]\d)$/.exec(
      String(value).trim()
    );

    if (!match) {
      throw new Error('Enter time using MM:SS.');
    }

    return Number(match[1]) * 60 + Number(match[2]);
  }

  function playerName(player) {
    return (
      player.jersey_number == null
        ? ''
        : '#' + player.jersey_number + ' '
    ) + player.display_name;
  }

  function card() {
    const node = el('section');

    node.style.cssText =
      'border:1px solid #555;' +
      'border-radius:10px;' +
      'padding:12px;' +
      'margin:10px 0';

    return node;
  }

  function label(text, control) {
    const node = el('label', text);
    node.append(control);
    return node;
  }

  function input(value = '') {
    const node = el('input');
    node.type = 'text';
    node.value = value;
    node.autocomplete = 'off';
    return node;
  }

  function select(options, selected = '') {
    const node = el('select');

    for (const option of options) {
      const item = el('option', option.label);
      item.value = option.value;
      node.append(item);
    }

    node.value = selected;
    return node;
  }

  function mount(config) {
    const {
      container,
      rpc,
      gameId,
      getSession,
      onChanged,
      isCurrent
    } = config;

    let history = null;
    let busy = false;
    let loading = false;
    let editor = null;
    let editorFeedback = null;

    const eventCards = new Map();

    const valid = () =>
      typeof isCurrent !== 'function' || isCurrent();

    const root = el('details');

    root.style.cssText =
      'border:1px solid #555;' +
      'border-radius:12px;' +
      'padding:12px;margin:16px 0';

    const summary = el(
      'summary',
      'Game History & Corrections'
    );

    summary.style.cssText =
      'font-weight:bold;cursor:pointer;padding:8px 0';

    const feedback = el('p', '');
    feedback.setAttribute('role', 'status');

    const content = el('div');

    root.append(summary, feedback, content);
    container.append(root);

    function message(text, error = false, target = null) {
      const destination =
        target || editorFeedback || feedback;

      destination.textContent = text;

      destination.style.color = error
        ? '#fca5a5'
        : '#86efac';
    }

    function closeEditor() {
      editor?.remove();
      editor = null;
      editorFeedback = null;
    }

    function session() {
      return typeof getSession === 'function'
        ? getSession()
        : null;
    }

    function canEdit() {
      return history?.corrections_allowed === true &&
        (
          !history.operator_required ||
          !!session()
        );
    }

    async function load() {
      if (loading || !valid()) return;

      loading = true;

      try {
        const data = await rpc(
          'get_coach_game_correction_history',
          { p_game_id: gameId }
        );

        if (!valid()) return;

        history = data;
        render();

      } catch (error) {
        message(
          'Unable to load history: ' + error.message,
          true
        );

      } finally {
        loading = false;
      }
    }

    function baseArgs(reason) {
      if (!canEdit()) {
        throw new Error(
          'Corrections are locked or game controls are required.'
        );
      }

      if (!reason.trim()) {
        throw new Error('A correction reason is required.');
      }

      return {
        p_game_id: gameId,
        p_session_id: session(),
        p_expected_revision: history.command_revision,
        p_reason: reason.trim()
      };
    }

    async function execute(name, extra, reason) {
      if (busy || loading || !valid()) return;

      if (!navigator.onLine) {
        message(
          'Reconnect before making corrections.',
          true
        );
        return;
      }

      busy = true;

      const eventId = extra.p_event_id ||
        (history.corrections || []).find(
          item => item.correction_id === extra.p_correction_id
        )?.event_id || extra.p_before_event_id;

      const controls = Array.from(
        root.querySelectorAll('button,input,select,textarea')
      );

      const disabledStates = controls.map(
        control => control.disabled
      );

      controls.forEach(control => {
        control.disabled = true;
      });

      message('Saving correction...');

      let saved = false;

      try {
        await rpc(name, {
          ...baseArgs(reason),
          ...extra
        });

        saved = true;

        if (!valid()) return;

        closeEditor();

        await load();

        const targetCard = eventCards.get(eventId);

        if (targetCard) {
          const notice = el('p');

          notice.setAttribute('role', 'status');

          targetCard.append(notice);

          message(
            'Correction saved successfully.',
            false,
            notice
          );

          targetCard.scrollIntoView({
            block: 'nearest'
          });

        } else {
          message(
            'Correction saved successfully.',
            false,
            feedback
          );
        }

        if (typeof onChanged === 'function') {
          try {
            await onChanged();
          } catch (error) {
            message(
              'Correction saved. Refresh the game display: ' +
              error.message,
              true,
              feedback
            );
          }
        }

      } catch (error) {
        message(
          saved
            ? 'Correction saved. Refresh history: ' + error.message
            : 'Correction rejected: ' + error.message,
          true
        );

      } finally {
        busy = false;

        controls.forEach((control, index) => {
          control.disabled = disabledStates[index];
        });
      }
    }

    function openEditor(title, host) {
      if (busy || loading || !canEdit()) return null;

      closeEditor();

      feedback.textContent = '';

      editor = card();

      editor.style.borderColor = '#f59e0b';

      editorFeedback = el('p', '');
      editorFeedback.setAttribute('role', 'status');

      editor.append(
        el('h3', title),
        btn('Cancel', closeEditor),
        editorFeedback
      );

      (host || content).append(editor);

      return editor;
    }

    function revealEditor(parent) {
      if (!parent) return;

      parent.scrollIntoView({
        block: 'nearest',
        behavior: 'smooth'
      });
    }

    function addReason(parent) {
      const reason = el('textarea');

      reason.rows = 2;
      reason.required = true;
      reason.placeholder =
        'Explain why this correction is needed';

      parent.append(label('Correction reason', reason));

      return reason;
    }

    function editTime(event, host) {
      const parent = openEditor(
        'Edit substitution time',
        host
      );

      if (!parent) return;

      parent.append(
        el(
          'p',
          'Half ' + event.period_number +
          ' | Original time: ' +
          formatTime(event.clock_seconds)
        )
      );

      const time = input(
        formatTime(event.clock_seconds)
      );

      parent.append(
        label('Corrected time (MM:SS)', time)
      );

      const reason = addReason(parent);

      parent.append(
        btn('Save corrected time', async () => {
          try {
            const seconds = parseTime(time.value);

            if (!window.confirm(
              'Save this historical time correction?'
            )) return;

            await execute(
              'correct_event_time',
              {
                p_event_id: event.event_id,
                p_new_seconds: seconds
              },
              reason.value
            );

          } catch (error) {
            message(error.message, true);
          }
        })
      );

      revealEditor(parent);
    }

    function lineupBefore(event) {
      const slots = new Map();

      const events = [...(history.events || [])]
        .filter(item => !item.voided)
        .sort(
          (a, b) =>
            Number(a.event_sequence) -
            Number(b.event_sequence)
        );

      for (const item of events) {
        if (
          Number(item.event_sequence) >=
          Number(event.event_sequence)
        ) break;

        if (
          Number(item.period_number) !==
          Number(event.period_number)
        ) continue;

        const participants = item.participants || [];

        for (const player of participants) {
          if (player.action === 'exit') {
            slots.delete(Number(player.court_slot));
          }
        }

        for (const player of participants) {
          if (player.action === 'enter') {
            slots.set(
              Number(player.court_slot),
              player
            );
          }
        }
      }

      return [...slots.values()];
    }

    function editPlayers(event, host) {
      const parent = openEditor(
        'Correct substitution players',
        host
      );

      if (!parent) return;

      const exits = (event.participants || [])
        .filter(player => player.action === 'exit')
        .sort((a, b) => a.court_slot - b.court_slot);

      const entries = (event.participants || [])
        .filter(player => player.action === 'enter');

      const previousLineup = lineupBefore(event);

      const courtIds = new Set(
        previousLineup.map(player => player.player_id)
      );

      const available = (history.players || [])
        .filter(player =>
          player.availability === 'present' &&
          !courtIds.has(player.player_id)
        );

      const options = [
        { value: '', label: 'Choose player' },
        ...available.map(player => ({
          value: player.player_id,
          label: playerName(player)
        }))
      ];

      const selections = [];

      parent.append(
        el(
          'p',
          'Half ' + event.period_number +
          ' | ' + formatTime(event.clock_seconds)
        ),
        el(
          'p',
          'This correction preserves the original outgoing court slots.'
        )
      );

      for (const outgoing of exits) {
        const incoming = entries.find(
          player =>
            Number(player.court_slot) ===
            Number(outgoing.court_slot)
        );

        const group = card();

        group.append(
          el('p', 'OUT: ' + playerName(outgoing))
        );

        const choice = select(
          options,
          incoming?.player_id || ''
        );

        group.append(
          label('Correct incoming player', choice)
        );

        selections.push(choice);
        parent.append(group);
      }

      const reason = addReason(parent);

      parent.append(
        btn('Save player correction', async () => {
          const ids = selections.map(
            choice => choice.value
          );

          if (
            !ids.length ||
            ids.some(id => !id) ||
            new Set(ids).size !== ids.length
          ) {
            message(
              'Choose distinct incoming players.',
              true
            );
            return;
          }

          if (!window.confirm(
            'Correct this historical substitution?'
          )) return;

          await execute(
            'correct_substitution_players',
            {
              p_event_id: event.event_id,
              p_outgoing_ids: exits.map(
                player => player.player_id
              ),
              p_incoming_ids: ids
            },
            reason.value
          );
        })
      );

      revealEditor(parent);
    }

    function insertSubstitution(host, initialAnchor = '') {
      const parent = openEditor(
        'Insert missed substitution',
        host
      );

      if (!parent) return;

      const events = (history.events || [])
        .filter(event =>
          !event.voided &&
          [
            'substitution',
            'period_end',
            'game_end'
          ].includes(event.event_type)
        );

      const options = [
        { value: '', label: 'Choose insertion point' },
        ...events.map(event => ({
          value: event.event_id,
          label:
            'Half ' + event.period_number +
            ' | Before ' +
            formatTime(event.clock_seconds) +
            ' ' + event.event_type.replaceAll('_', ' ')
        }))
      ];

      if (history.game_status === 'in_progress') {
        options.push({
          value: 'current',
          label: 'After the latest event in the current half'
        });
      }

      const anchor = select(options, initialAnchor);

      parent.append(
        label('Insert before historical event', anchor)
      );

      const time = input('');
      time.placeholder = 'MM:SS';

      parent.append(
        label('Actual substitution time', time)
      );

      const choices = el('div');
      parent.append(choices);

      const outgoing = new Set();
      const incoming = new Set();

      let selectedAnchor = null;

      function drawChoices() {
        choices.replaceChildren();

        outgoing.clear();
        incoming.clear();

        selectedAnchor = events.find(
          event => event.event_id === anchor.value
        );

        if (anchor.value === 'current') {
          selectedAnchor = {
            event_id: null,
            event_sequence: Number.MAX_SAFE_INTEGER,
            period_number: history.period_number,
            clock_seconds: history.clock_seconds
          };
        }

        if (!selectedAnchor) return;

        const selectedCard =
          eventCards.get(selectedAnchor.event_id);

        if (selectedCard) {
          selectedCard.append(parent);
        } else if (host) {
          host.append(parent);
        }

        time.value = formatTime(
          selectedAnchor.clock_seconds
        );

        const court = lineupBefore(selectedAnchor);

        const courtIds = new Set(
          court.map(player => player.player_id)
        );

        const bench = (history.players || [])
          .filter(player =>
            player.availability === 'present' &&
            !courtIds.has(player.player_id)
          );

        for (const [title, players, selected] of [
          ['Players exiting', court, outgoing],
          ['Players entering', bench, incoming]
        ]) {
          choices.append(el('h4', title));

          for (const player of players) {
            const check = el('input');

            check.type = 'checkbox';
            check.style.width = 'auto';

            const row = el('label');

            row.style.cssText =
              'display:flex;align-items:center;gap:8px';

            row.append(
              check,
              document.createTextNode(playerName(player))
            );

            check.onchange = () => {
              if (check.checked) {
                selected.add(player.player_id);
              } else {
                selected.delete(player.player_id);
              }
            };

            choices.append(row);
          }
        }

        revealEditor(parent);
      }

      anchor.onchange = drawChoices;

      const reason = addReason(parent);

      parent.append(
        btn('Insert substitution', async () => {
          try {
            if (!selectedAnchor) {
              throw new Error(
                'Choose an insertion point.'
              );
            }

            if (
              !outgoing.size ||
              outgoing.size !== incoming.size
            ) {
              throw new Error(
                'Select equal numbers of outgoing and incoming players.'
              );
            }

            const seconds = parseTime(time.value);

            if (!window.confirm(
              'Insert this missed historical substitution?'
            )) return;

            await execute(
              'insert_missed_substitution',
              {
                p_period_number:
                  Number(selectedAnchor.period_number),
                p_clock_seconds: seconds,
                p_before_event_id:
                  selectedAnchor.event_id,
                p_outgoing_ids: [...outgoing],
                p_incoming_ids: [...incoming]
              },
              reason.value
            );

          } catch (error) {
            message(error.message, true);
          }
        })
      );

      if (initialAnchor) {
        drawChoices();
      }

      revealEditor(parent);
    }

    function voidEvent(event, host) {
      const parent = openEditor(
        'Remove incorrect substitution',
        host
      );

      if (!parent) return;

      parent.append(
        el(
          'p',
          'Half ' + event.period_number +
          ' | ' + formatTime(event.clock_seconds)
        ),
        el(
          'p',
          'The original event will remain in the audit history.'
        )
      );

      const reason = addReason(parent);

      parent.append(
        btn('Confirm removal', async () => {
          if (!window.confirm(
            'Remove this substitution from the playing-time record?'
          )) return;

          await execute(
            'void_substitution',
            { p_event_id: event.event_id },
            reason.value
          );
        })
      );

      revealEditor(parent);
    }

    function reverseCorrection(correction, host) {
      const redo = correction.correction_type === 'undo';

      const parent = openEditor(
        redo ? 'Redo correction' : 'Undo correction',
        host
      );

      if (!parent) return;

      parent.append(
        el(
          'p',
          'Original correction: ' +
          correction.correction_type.replaceAll('_', ' ')
        ),
        el('p', correction.reason || '')
      );

      const reason = addReason(parent);

      parent.append(
        btn(
          redo ? 'Confirm redo' : 'Confirm undo',
          async () => {
            if (!window.confirm(
              redo
                ? 'Restore this correction?'
                : 'Reverse this correction?'
            )) return;

            await execute(
              redo
                ? 'redo_game_correction'
                : 'undo_game_correction',
              {
                p_correction_id:
                  correction.correction_id
              },
              reason.value
            );
          }
        )
      );

      revealEditor(parent);
    }

    function correctionCard(correction, interactive = true) {
      const item = card();

      item.style.cssText +=
        ';border-color:#666;margin:8px 0';

      item.append(
        el(
          'strong',
          correction.correction_type.replaceAll('_', ' ')
        ),
        el('p', correction.reason || ''),
        el(
          'small',
          correction.corrected_at
            ? new Date(
                correction.corrected_at
              ).toLocaleString()
            : ''
        )
      );

      if (correction.has_been_reversed) {
        item.append(el('p', 'Reversed'));

      } else if (
        interactive &&
        canEdit() &&
        [
          'event_time_correction',
          'substitution_correction',
          'event_void',
          'undo',
          'redo'
        ].includes(correction.correction_type)
      ) {
        item.append(
          btn(
            correction.correction_type === 'undo'
              ? 'Redo correction'
              : 'Undo correction',
            () => reverseCorrection(correction, item)
          )
        );
      }

      return item;
    }

    function render() {
      closeEditor();
      content.replaceChildren();
      eventCards.clear();

      if (!history) return;

      content.append(
        el(
          'p',
          (history.is_simulation
            ? 'PRACTICE GAME'
            : 'OFFICIAL GAME') +
          ' | ' + history.opponent
        ),
        btn('Refresh history', load)
      );

      const insertionHost = el('div');

      if (!history.corrections_allowed) {
        content.append(
          el('p', 'Historical corrections are locked.')
        );

      } else if (!canEdit()) {
        content.append(
          el(
            'p',
            'Take game controls to make historical corrections.'
          )
        );

      } else {
        insertionHost.append(
          btn(
            '+ Insert missed substitution',
            () => insertSubstitution(insertionHost)
          )
        );

        content.append(insertionHost);
      }

      content.append(
        el('h3', 'Game event history')
      );

      const events = [...(history.events || [])]
        .sort(
          (a, b) =>
            Number(b.event_sequence) -
            Number(a.event_sequence)
        );

      const corrections = history.corrections || [];

      if (!events.length) {
        content.append(el('p', 'No recorded events.'));
      }

      for (const event of events) {
        const item = card();

        eventCards.set(event.event_id, item);

        item.append(
          el(
            'strong',
            'Half ' + event.period_number +
            ' | ' + formatTime(event.clock_seconds)
          ),
          el(
            'p',
            event.event_type.replaceAll('_', ' ') +
            (event.voided ? ' - REMOVED' : '')
          )
        );

        for (const action of ['exit', 'enter']) {
          const players = (event.participants || [])
            .filter(player => player.action === action);

          if (players.length) {
            const line = el(
              'p',
              (action === 'exit' ? 'OUT: ' : 'IN: ') +
              players.map(playerName).join(', ')
            );

            line.style.color = action === 'exit'
              ? '#fca5a5'
              : '#86efac';

            item.append(line);
          }
        }

        const controls = el('div');

        controls.style.cssText =
          'display:flex;flex-wrap:wrap;gap:6px';

        const inlineHost = el('div');

        if (
          canEdit() &&
          event.event_type === 'substitution' &&
          !event.voided
        ) {
          controls.append(
            btn(
              'Edit time',
              () => editTime(event, inlineHost)
            ),
            btn(
              'Edit players',
              () => editPlayers(event, inlineHost)
            ),
            btn(
              'Remove',
              () => voidEvent(event, inlineHost)
            )
          );
        }

        if (
          canEdit() &&
          !event.voided &&
          [
            'substitution',
            'period_end',
            'game_end'
          ].includes(event.event_type)
        ) {
          controls.append(
            btn(
              'Insert before',
              () => insertSubstitution(
                inlineHost,
                event.event_id
              )
            )
          );
        }

        item.append(controls, inlineHost);

        const eventCorrections = corrections.filter(
          correction =>
            correction.event_id === event.event_id
        );

        if (eventCorrections.length) {
          const audit = el('details');

          audit.open = true;

          audit.append(
            el(
              'summary',
              'Corrections (' +
              eventCorrections.length +
              ')'
            )
          );

          for (const correction of eventCorrections) {
            audit.append(
              correctionCard(correction)
            );
          }

          item.append(audit);
        }

        content.append(item);
      }

      const fullAudit = el('details');

      fullAudit.style.marginTop = '16px';

      fullAudit.append(
        el(
          'summary',
          'Complete correction audit history (' +
          corrections.length +
          ')'
        )
      );

      if (!corrections.length) {
        fullAudit.append(
          el('p', 'No historical corrections recorded.')
        );
      }

      for (const correction of corrections) {
        const linkedCard =
          eventCards.get(correction.event_id);

        const item = correctionCard(
          correction,
          !linkedCard
        );

        if (linkedCard) {
          item.append(
            btn('Go to event', () => {
              linkedCard.scrollIntoView({
                block: 'start',
                behavior: 'smooth'
              });
            })
          );
        }

        fullAudit.append(item);
      }

      content.append(fullAudit);
    }

    root.addEventListener('toggle', () => {
      if (root.open && !history) {
        load();
      }
    });

    return {
      refresh: load,
      element: root,
      destroy: () => root.remove()
    };
  }

  window.GametimeCorrections = Object.freeze({
    version: '11D.7E-A',
    mount
  });

})();
