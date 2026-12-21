use crate::domain::graph::{GraphLinkDto, GraphNodeDto, GraphQuery, MemoryGraphDto};
use crate::domain::memory::{primary_tag, MemoryItem};
use std::collections::HashMap;

const KINDS: [&str; 8] = [
    "note", "chat", "idea", "doc", "link", "voice", "photo", "vault",
];
const CLUSTER_BASE: i32 = -100;
const NETWORK_DEFAULT: u32 = 1_500;

struct Rng(u32);

impl Rng {
    fn next_f32(&mut self) -> f32 {
        self.0 = self.0.wrapping_add(0x6d2b79f5);
        let mut t = self.0;
        t = (t ^ t >> 15).wrapping_mul(1 | t);
        t ^= t.wrapping_add((t ^ t >> 7).wrapping_mul(61 | t));
        ((t ^ t >> 14) as f32) / 4294967296.0
    }
}

struct Body {
    id: i32,
    tag: String,
    title: String,
    x: f32,
    y: f32,
    vx: f32,
    vy: f32,
    r: f32,
    degree: u32,
    cluster: bool,
    count: u32,
}

pub fn build_memory_graph(items: &[MemoryItem], query: &GraphQuery) -> MemoryGraphDto {
    let kinds = resolve_kinds(query.kinds.as_ref());
    let focus_kind = query
        .focus_kind
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| s.to_lowercase());

    match query.mode.as_str() {
        "network" => {
            let limit = query.limit.unwrap_or(NETWORK_DEFAULT).clamp(40, 30_000) as usize;
            build_network(items, &kinds, focus_kind.as_deref(), limit)
        }
        _ => build_overview(items, &kinds),
    }
}

fn resolve_kinds(kinds: Option<&Vec<String>>) -> Vec<String> {
    let mut out = Vec::new();
    if let Some(list) = kinds {
        for name in list {
            let tag = name.trim().to_lowercase();
            if !tag.is_empty() && !out.contains(&tag) {
                out.push(tag);
            }
        }
    }
    out
}

fn shows_all(kinds: &[String]) -> bool {
    kinds.is_empty() || KINDS.iter().all(|kind| kinds.iter().any(|item| item == kind))
}

fn tag_allowed(tag: &str, kinds: &[String]) -> bool {
    shows_all(kinds) || kinds.iter().any(|item| item == tag)
}

fn cluster_title(tag: &str) -> String {
    match tag {
        "note" => "Заметки".into(),
        "chat" => "Чаты".into(),
        "idea" => "Идеи".into(),
        "doc" => "Документы".into(),
        "link" => "Ссылки".into(),
        "voice" => "Голос".into(),
        "photo" => "Фото".into(),
        "vault" => "Мультипапки".into(),
        other => other.to_string(),
    }
}

fn cluster_id(index: usize) -> i32 {
    CLUSTER_BASE - index as i32
}

fn layout_iterations(n: usize) -> usize {
    if n > 1_000 {
        55
    } else if n > 400 {
        75
    } else {
        95
    }
}

fn build_overview(items: &[MemoryItem], kinds: &[String]) -> MemoryGraphDto {
    let total = items.len() as u32;
    let world = 2200.0;
    let mid = world * 0.5;
    let mut rng = Rng(12042);
    let mut tags = Vec::<String>::new();
    let mut counts = HashMap::<String, u32>::new();
    for item in items {
        let tag = primary_tag(item);
        if !tag_allowed(&tag, kinds) {
            continue;
        }
        if !counts.contains_key(&tag) {
            tags.push(tag.clone());
        }
        *counts.entry(tag).or_insert(0) += 1;
    }

    let mut bodies = Vec::new();
    bodies.push(Body {
        id: -1,
        tag: "vault".into(),
        title: "Память".into(),
        x: mid,
        y: mid,
        vx: 0.0,
        vy: 0.0,
        r: 14.0,
        degree: 0,
        cluster: false,
        count: total,
    });

    let mut links: Vec<(i32, i32)> = Vec::new();

    for (i, tag) in tags.iter().enumerate() {
        let angle = (i as f32 / tags.len().max(1) as f32) * std::f32::consts::TAU
            + rng.next_f32() * 0.2;
        let dist = 320.0 + rng.next_f32() * 80.0;
        let count = counts.get(tag).copied().unwrap_or(0);
        let t = (count as f32 / total.max(1) as f32).sqrt();
        bodies.push(Body {
            id: cluster_id(i),
            tag: tag.clone(),
            title: cluster_title(tag),
            x: mid + angle.cos() * dist,
            y: mid + angle.sin() * dist,
            vx: 0.0,
            vy: 0.0,
            r: 10.0 + t * 16.0,
            degree: 0,
            cluster: true,
            count,
        });
        links.push((-1, cluster_id(i)));
    }

    for i in 0..tags.len() {
        for j in (i + 1)..tags.len() {
            if rng.next_f32() > 0.45 {
                links.push((cluster_id(i), cluster_id(j)));
            }
        }
    }

    apply_degrees(&mut bodies, &links);
    relax(&mut bodies, &links, mid, world, 70);
    finish(bodies, links, world, "overview", total)
}

fn build_network(
    items: &[MemoryItem],
    kinds: &[String],
    focus: Option<&str>,
    limit: usize,
) -> MemoryGraphDto {
    let selected: Vec<&MemoryItem> = items
        .iter()
        .filter(|item| {
            let tag = primary_tag(item);
            if let Some(name) = focus {
                tag == name
            } else {
                tag_allowed(&tag, kinds)
            }
        })
        .take(limit)
        .collect();

    let total = items.len() as u32;
    let take = selected.len();
    let world = (1600.0 + (take as f32).sqrt() * 72.0).clamp(1600.0, 12_000.0);
    let mid = world * 0.5;
    let mut rng = Rng(12042 + take as u32);

    let mut bodies = Vec::with_capacity(take + 1);
    bodies.push(Body {
        id: -1,
        tag: "vault".into(),
        title: "Память".into(),
        x: mid,
        y: mid,
        vx: 0.0,
        vy: 0.0,
        r: 12.0,
        degree: 0,
        cluster: false,
        count: total,
    });

    let mut id_by_uuid = HashMap::<&str, i32>::new();
    for (i, item) in selected.iter().enumerate() {
        let id = i as i32;
        id_by_uuid.insert(item.id.as_str(), id);
        let angle = rng.next_f32() * std::f32::consts::TAU;
        let dist = 160.0 + rng.next_f32() * (world * 0.4);
        bodies.push(Body {
            id,
            tag: primary_tag(item),
            title: item.title.clone(),
            x: mid + angle.cos() * dist,
            y: mid + angle.sin() * dist,
            vx: 0.0,
            vy: 0.0,
            r: 3.4,
            degree: 0,
            cluster: false,
            count: 1,
        });
    }

    let mut links: Vec<(i32, i32)> = Vec::new();
    for (i, item) in selected.iter().enumerate() {
        let id = i as i32;
        links.push((-1, id));
        for token in item.related.split(|c: char| c == ',' || c.is_whitespace()) {
            let token = token.trim();
            if token.is_empty() {
                continue;
            }
            if let Some(&other) = id_by_uuid.get(token) {
                if other != id {
                    links.push((id, other));
                }
            }
        }
        if i + 1 < selected.len() && primary_tag(selected[i]) == primary_tag(selected[i + 1]) {
            links.push((id, (i + 1) as i32));
        }
    }

    apply_degrees(&mut bodies, &links);
    let max_degree = bodies
        .iter()
        .filter(|b| b.id >= 0)
        .map(|b| b.degree)
        .max()
        .unwrap_or(1)
        .max(1);
    for body in &mut bodies {
        if body.id == -1 {
            body.r = 12.0;
        } else {
            let t = (body.degree as f32 / max_degree as f32).sqrt();
            body.r = 2.6 + t * 4.8;
        }
    }

    let iterations = layout_iterations(bodies.len());
    relax(&mut bodies, &links, mid, world, iterations);
    finish(bodies, links, world, "network", total)
}

fn apply_degrees(bodies: &mut [Body], links: &[(i32, i32)]) {
    let mut degree = HashMap::<i32, u32>::new();
    for &(a, b) in links {
        *degree.entry(a).or_insert(0) += 1;
        *degree.entry(b).or_insert(0) += 1;
    }
    for body in bodies {
        body.degree = *degree.get(&body.id).unwrap_or(&0);
    }
}

fn finish(
    bodies: Vec<Body>,
    links: Vec<(i32, i32)>,
    world: f32,
    mode: &str,
    total: u32,
) -> MemoryGraphDto {
    let nodes = bodies
        .into_iter()
        .map(|b| GraphNodeDto {
            id: b.id,
            kind: b.tag,
            title: b.title,
            x: b.x,
            y: b.y,
            r: b.r,
            degree: b.degree,
            cluster: b.cluster,
            count: b.count,
        })
        .collect();

    let links = links
        .into_iter()
        .enumerate()
        .map(|(i, (source, target))| GraphLinkDto {
            id: format!("l-{i}"),
            source,
            target,
        })
        .collect();

    MemoryGraphDto {
        nodes,
        links,
        world,
        mode: mode.into(),
        total,
    }
}

fn relax(bodies: &mut [Body], links: &[(i32, i32)], mid: f32, world: f32, iterations: usize) {
    let n = bodies.len();
    if n == 0 {
        return;
    }

    let mut index = HashMap::<i32, usize>::with_capacity(n);
    for (i, body) in bodies.iter().enumerate() {
        index.insert(body.id, i);
    }

    let cell = (60.0 + world / 48.0).clamp(56.0, 140.0);
    let link_dist = if n > 8_000 { 150.0 } else { 210.0 };
    let charge = if n > 8_000 { -120.0 } else { -190.0 };
    let center_pull = if n > 8_000 { 0.0025 } else { 0.004 };

    for iter in 0..iterations {
        let alpha = 1.0 - iter as f32 / iterations as f32;
        let mut fx = vec![0.0f32; n];
        let mut fy = vec![0.0f32; n];

        for &(a_id, b_id) in links {
            let Some(&ia) = index.get(&a_id) else { continue };
            let Some(&ib) = index.get(&b_id) else { continue };
            let dx = bodies[ib].x - bodies[ia].x;
            let dy = bodies[ib].y - bodies[ia].y;
            let dist = (dx * dx + dy * dy).sqrt().max(1.0);
            let force = (dist - link_dist) * 0.024 * alpha;
            let fxv = dx / dist * force;
            let fyv = dy / dist * force;
            fx[ia] += fxv;
            fy[ia] += fyv;
            fx[ib] -= fxv;
            fy[ib] -= fyv;
        }

        let mut grid: HashMap<(i32, i32), Vec<usize>> = HashMap::new();
        for (i, body) in bodies.iter().enumerate() {
            let cx = (body.x / cell).floor() as i32;
            let cy = (body.y / cell).floor() as i32;
            grid.entry((cx, cy)).or_default().push(i);
        }

        for (i, body) in bodies.iter().enumerate() {
            let cx = (body.x / cell).floor() as i32;
            let cy = (body.y / cell).floor() as i32;
            for ox in -1..=1 {
                for oy in -1..=1 {
                    let Some(bucket) = grid.get(&(cx + ox, cy + oy)) else {
                        continue;
                    };
                    for &j in bucket {
                        if j <= i {
                            continue;
                        }
                        let dx = bodies[j].x - body.x;
                        let dy = bodies[j].y - body.y;
                        let dist2 = dx * dx + dy * dy;
                        if dist2 > cell * cell * 4.0 || dist2 < 0.01 {
                            continue;
                        }
                        let dist = dist2.sqrt();
                        let min_dist = bodies[i].r + bodies[j].r + 40.0;
                        let mut force = charge * alpha / dist2;
                        if dist < min_dist {
                            force -= (min_dist - dist) * 1.05;
                        }
                        let fxv = dx / dist * force;
                        let fyv = dy / dist * force;
                        fx[i] += fxv;
                        fy[i] += fyv;
                        fx[j] -= fxv;
                        fy[j] -= fyv;
                    }
                }
            }
        }

        for (i, body) in bodies.iter_mut().enumerate() {
            if body.id == -1 {
                body.x = mid;
                body.y = mid;
                body.vx = 0.0;
                body.vy = 0.0;
                continue;
            }
            fx[i] += (mid - body.x) * center_pull;
            fy[i] += (mid - body.y) * center_pull;
            body.vx = (body.vx + fx[i]) * 0.62;
            body.vy = (body.vy + fy[i]) * 0.62;
            body.x = (body.x + body.vx).clamp(40.0, world - 40.0);
            body.y = (body.y + body.vy).clamp(40.0, world - 40.0);
        }
    }
}
