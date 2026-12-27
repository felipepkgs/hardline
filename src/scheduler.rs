use super::*;
use std::time::Instant;

pub(super) fn validate(s: &Settings) -> Result<()> {
    ensure!(
        [s.down_limit, s.up_limit]
            .into_iter()
            .all(|n| n == 0 || (16..=4194303).contains(&n)),
        "Use 0 or at least 16 KiB/s"
    );
    ensure!(
        s.ratio_limit.is_finite() && s.ratio_limit >= 0.,
        "Choose a nonnegative ratio"
    );
    Ok(())
}
pub(super) fn apply(session: &Session, s: &Settings) -> Result<()> {
    validate(s)?;
    let rate = |n: u32, slow: u32| {
        std::num::NonZeroU32::new(
            1024 * if s.slow && (n == 0 || n > slow) {
                slow
            } else {
                n
            },
        )
    };
    session.ratelimits.set_download_bps(rate(s.down_limit, 512));
    session.ratelimits.set_upload_bps(rate(s.up_limit, 128));
    Ok(())
}
fn pause(slots: &mut usize, suspended: bool, done: bool, seed: bool, paused: bool) -> bool {
    if suspended {
        return true;
    }
    if done {
        return !seed;
    }
    if paused || *slots == 0 {
        return true;
    }
    *slots -= 1;
    false
}
pub(super) fn limit_reached(e: &Entry, s: &Settings, total: u64) -> bool {
    (s.seed_minutes > 0 && e.seed_ms >= u64::from(s.seed_minutes) * 60000)
        || (s.ratio_limit > 0. && total > 0 && e.sent as f64 / total as f64 >= s.ratio_limit)
}
#[derive(Default)]
pub(super) struct Meter {
    last: Option<Instant>,
    uploaded: u64,
}
impl Meter {
    fn record(&mut self, e: &mut Entry, uploaded: u64, seeding: bool) -> bool {
        let before = (e.seed_ms / 60000, e.sent / 16777216);
        e.sent += uploaded.saturating_sub(self.uploaded);
        self.uploaded = uploaded;
        if let Some(last) = self.last.take() {
            e.seed_ms += last.elapsed().as_millis() as u64;
        }
        if seeding {
            self.last = Some(Instant::now());
        }
        before != (e.seed_ms / 60000, e.sent / 16777216)
    }
}
impl Queue {
    pub async fn checkpoint(&self) -> Result<()> {
        let _writer = self.writer.lock().await;
        let s = self.state.lock().await;
        if !s.meters.is_empty() {
            self.save(&s.store)?;
        }
        Ok(())
    }

    pub async fn control(self: &Arc<Self>, action: &str) -> Result<()> {
        let writer = self.writer.lock().await;
        let mut next = self.state.lock().await.store.clone();
        match action {
            "pause_all" => next.suspended = true,
            "resume_all" => next.suspended = false,
            "slow" => next.settings.slow = !next.settings.slow,
            _ => anyhow::bail!("Unknown queue action"),
        }
        self.save(&next)?;
        apply(&self.session, &next.settings)?;
        let mut state = self.state.lock().await;
        state.store = next;
        let mut restart = Vec::new();
        if action == "pause_all" {
            // Cancel network metadata resolution. Cached checks use local files only.
            let ids: Vec<_> = state
                .tasks
                .keys()
                .filter(|id| !self.metadata(id).exists())
                .cloned()
                .collect();
            for id in ids {
                if let Some(task) = state.tasks.remove(&id) {
                    task.abort();
                }
            }
        } else if action == "resume_all" {
            for e in &state.store.items {
                if !e.paused
                    && !e.removing
                    && e.waiting.is_empty()
                    && !state.errors.contains_key(&e.id)
                    && !state.handles.contains_key(&e.id)
                {
                    restart.push(e.id.clone());
                }
            }
        }
        drop(state);
        for id in restart {
            self.start(id, false).await;
        }
        drop(writer);
        self.tick().await
    }
    pub async fn tick(&self) -> Result<()> {
        let _writer = self.writer.lock().await;
        let handles = {
            let s = self.state.lock().await;
            s.store
                .items
                .iter()
                .enumerate()
                .filter_map(|(index, e)| {
                    let handle = s.handles.get(&e.id)?;
                    Some((
                        index,
                        e.id.clone(),
                        e.seed,
                        e.paused,
                        e.completed,
                        handle.clone(),
                    ))
                })
                .collect::<Vec<_>>()
        };
        let (settings, suspended) = {
            let s = self.state.lock().await;
            (s.store.settings.clone(), s.store.suspended)
        };
        let mut slots = settings.downloads;
        let (mut bytes, mut total) = (0u128, 0u128);
        let mut dirty = false;
        for (index, id, seed, paused, completed, h) in handles {
            let stats = h.stats();
            if !matches!(
                stats.state,
                TorrentStatsState::Paused | TorrentStatsState::Live
            ) {
                continue;
            }
            let stop_seed = {
                let mut s = self.state.lock().await;
                let State { meters, store, .. } = &mut *s;
                let e = &mut store.items[index];
                let checkpoint = meters.entry(id.clone()).or_default().record(
                    e,
                    stats.uploaded_bytes,
                    stats.finished && seed && !h.is_paused(),
                );
                let time_reached = settings.seed_minutes > 0
                    && e.seed_ms >= u64::from(settings.seed_minutes) * 60000;
                let ratio_reached = settings.ratio_limit > 0.
                    && stats.total_bytes > 0
                    && e.sent as f64 / stats.total_bytes as f64 >= settings.ratio_limit;
                let stop = seed && stats.finished && limit_reached(e, &settings, stats.total_bytes);
                if stop {
                    e.seed = false;
                    e.seed_stop = Some(match (time_reached, ratio_reached) {
                        (true, true) => "Time and share ratio limits reached".into(),
                        (true, false) => format!(
                            "Seed time limit reached ({} minutes)",
                            settings.seed_minutes
                        ),
                        (false, true) => {
                            format!("Share ratio limit reached ({:.2})", settings.ratio_limit)
                        }
                        (false, false) => unreachable!(),
                    });
                }
                dirty |= checkpoint || stop;
                stop
            };
            let should_pause = pause(
                &mut slots,
                suspended,
                stats.finished,
                seed && !stop_seed,
                paused,
            );
            if !stats.finished && !should_pause {
                bytes += u128::from(stats.progress_bytes);
                total += u128::from(stats.total_bytes);
            }
            let transition = if should_pause && !h.is_paused() {
                self.session
                    .pause(&h)
                    .await
                    .context("Could not pause torrent")
            } else if !should_pause && h.is_paused() {
                self.session
                    .unpause(&h)
                    .await
                    .context("Could not resume torrent")
            } else {
                Ok(())
            };
            let mut s = self.state.lock().await;
            if let Err(err) = transition {
                s.errors.insert(id.clone(), explain_error(&err));
                continue;
            }
            s.errors.remove(&id);
            if stats.finished && !completed {
                let mut next = s.store.clone();
                next.items[index].completed = true;
                drop(s);
                let saved = self.save(&next);
                let mut s = self.state.lock().await;
                if let Err(err) = saved {
                    s.errors.insert(id.clone(), explain_error(&err));
                    continue;
                }
                s.store = next;
                let e = &s.store.items[index];
                if s.store.settings.notify
                    && let Some(path) = &e.output
                {
                    platform::notify(e.name.clone(), e.root.join(path));
                }
            }
        }
        let mut state = self.state.lock().await;
        if dirty {
            self.save(&state.store)?;
        }
        state.progress = (total > 0).then(|| (bytes * 100 / total).min(100) as u64);
        Ok(())
    }
}
