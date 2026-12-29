//! Structural comparison with RFC 6901 pointers. Retain source slices for
//! previews so a JS client never rounds a 64-bit integer through a double.
use serde::Serialize;
use std::collections::{BTreeMap, BTreeSet};

#[derive(Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Change {
    pub path: String,
    pub kind: &'static str,
    pub left: Option<String>,
    pub right: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub left_path: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub right_path: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub identity: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub move_left_to: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub move_right_to: Option<String>,
}

#[derive(Debug)]
struct Node<'a> {
    // Object members start at their key. Other entries start at their own value.
    member: usize,
    start: usize,
    raw: &'a str,
    value: Value<'a>,
}
#[derive(Debug)]
enum Value<'a> {
    Object(BTreeMap<String, Node<'a>>),
    List(Vec<Node<'a>>),
    Text(String),
    Number(String),
    Atom,
}

struct Reader<'a> {
    input: &'a str,
    at: usize,
}

impl<'a> Reader<'a> {
    fn peek(&self) -> Option<u8> {
        self.input.as_bytes().get(self.at).copied()
    }
    fn space(&mut self) {
        while matches!(self.peek(), Some(b' ' | b'\r' | b'\n' | b'\t')) {
            self.at += 1;
        }
    }
    fn eat(&mut self, c: u8) -> bool {
        if self.peek() == Some(c) {
            self.at += 1;
            true
        } else {
            false
        }
    }
    fn error(&self, msg: &str) -> String {
        let s = &self.input[..self.at];
        format!(
            "{}:{} {}",
            s.bytes().filter(|c| *c == b'\n').count() + 1,
            s.rsplit('\n').next().unwrap_or("").chars().count() + 1,
            msg
        )
    }
    fn string(&mut self) -> Result<String, String> {
        let start = self.at;
        if !self.eat(b'"') {
            return Err(self.error("expected a string"));
        }
        let mut escaped = false;
        while let Some(b) = self.peek() {
            self.at += 1;
            if escaped {
                escaped = false;
            } else if b == b'\\' {
                escaped = true;
            } else if b == b'"' {
                return serde_json::from_str(&self.input[start..self.at])
                    .map_err(|_| self.error("invalid string"));
            }
        }
        Err(self.error("unterminated string"))
    }
    fn node(&mut self, depth: usize) -> Result<Node<'a>, String> {
        if depth > 128 {
            return Err(self.error("nesting exceeds 128"));
        }
        self.space();
        let start = self.at;
        let value = match self.peek() {
            Some(b'{') => {
                self.at += 1;
                self.space();
                let mut map = BTreeMap::new();
                if !self.eat(b'}') {
                    loop {
                        self.space();
                        let member = self.at;
                        let key = self.string()?;
                        self.space();
                        if !self.eat(b':') {
                            return Err(self.error("expected ':'"));
                        }
                        let mut node = self.node(depth + 1)?;
                        node.member = member;
                        if map.insert(key, node).is_some() {
                            return Err(self.error("duplicate object key"));
                        }
                        self.space();
                        if self.eat(b'}') {
                            break;
                        }
                        if !self.eat(b',') {
                            return Err(self.error("expected ',' or '}'"));
                        }
                    }
                }
                Value::Object(map)
            }
            Some(b'[') => {
                self.at += 1;
                self.space();
                let mut list = vec![];
                if !self.eat(b']') {
                    loop {
                        list.push(self.node(depth + 1)?);
                        self.space();
                        if self.eat(b']') {
                            break;
                        }
                        if !self.eat(b',') {
                            return Err(self.error("expected ',' or ']'"));
                        }
                    }
                }
                Value::List(list)
            }
            Some(b'"') => Value::Text(self.string()?),
            Some(b'-' | b'0'..=b'9') => {
                while matches!(
                    self.peek(),
                    Some(b'0'..=b'9' | b'-' | b'+' | b'e' | b'E' | b'.')
                ) {
                    self.at += 1;
                }
                let s = &self.input[start..self.at];
                s.parse::<serde_json::Number>()
                    .map_err(|_| self.error("invalid number"))?;
                Value::Number(decimal(s))
            }
            _ => {
                let keyword = ["null", "true", "false"]
                    .into_iter()
                    .find(|s| self.input[start..].starts_with(s))
                    .ok_or_else(|| self.error("expected a JSON value"))?;
                self.at += keyword.len();
                Value::Atom
            }
        };
        Ok(Node {
            member: start,
            start,
            value,
            raw: &self.input[start..self.at],
        })
    }
}
// Normalize without floating point or expanding large exponents.
fn decimal(s: &str) -> String {
    let (digits, exp) = s.split_once(['e', 'E']).unwrap_or((s, "0"));
    let Ok(exp) = exp.parse::<i128>() else {
        return s.to_owned();
    };
    let places = digits.split_once('.').map_or(0, |v| v.1.len());
    let n = digits.trim_start_matches('-').replace('.', "");
    let n = n.trim_start_matches('0');
    if n.is_empty() {
        return "0".into();
    }
    let core = n.trim_end_matches('0');
    let Some(power) = exp.checked_add((n.len() - core.len()) as i128 - places as i128) else {
        return s.to_owned();
    };
    format!(
        "{}{core}e{power}",
        if s.starts_with('-') { "-" } else { "" }
    )
}
fn parse(s: &str) -> Result<Node<'_>, String> {
    let mut r = Reader { input: s, at: 0 };
    let value = r.node(0)?;
    r.space();
    if r.peek().is_some() {
        return Err(r.error("unexpected trailing content"));
    }
    Ok(value)
}
/// A location can point to an existing member or to a slot for an addition.
/// Keep both pointers: keyed array records can occupy different positions on
/// each side. Offsets refer to the original input, never a JS-parsed number.
#[derive(Clone)]
struct Location<'a> {
    path: String,
    item: Option<&'a Node<'a>>,
    parent: Option<&'a Node<'a>>,
    // A destination array insertion point, measured *before* taking a move out.
    slot: Option<usize>,
}
impl<'a> Location<'a> {
    fn root(node: &'a Node<'a>) -> Self {
        Self {
            path: String::new(),
            item: Some(node),
            parent: None,
            slot: None,
        }
    }
    fn child(&self, token: &str, item: Option<&'a Node<'a>>) -> Self {
        Self {
            path: format!("{}/{token}", self.path),
            item,
            parent: self.item,
            slot: None,
        }
    }
    fn element(&self, list: &'a [Node<'a>], index: Option<usize>, slot: usize) -> Self {
        Self {
            path: format!("{}/{}", self.path, index.unwrap_or(slot)),
            item: index.map(|i| &list[i]),
            parent: self.item,
            slot: Some(slot),
        }
    }
    fn move_target(&self) -> Option<String> {
        let Value::List(list) = &self.parent?.value else {
            return None;
        };
        let slot = self.slot?;
        let start = self.item?.start;
        let index = slot - usize::from(slot != 0 && list[slot - 1].start >= start);
        Some(format!("{}/{index}", self.path.rsplit_once('/')?.0))
    }
}

struct Delta<'a> {
    left: Location<'a>,
    right: Location<'a>,
    kind: &'static str,
    identity: Option<String>,
}
impl Delta<'_> {
    fn describe(self) -> Change {
        let moved = self.kind == "moved";
        let path = if self.left.item.is_some() {
            self.left.path.clone()
        } else {
            self.right.path.clone()
        };
        let distinct = self.left.path != self.right.path;
        Change {
            path,
            kind: self.kind,
            left: self.left.item.map(|n| n.raw.to_owned()),
            right: self.right.item.map(|n| n.raw.to_owned()),
            move_left_to: if moved { self.left.move_target() } else { None },
            move_right_to: if moved {
                self.right.move_target()
            } else {
                None
            },
            left_path: distinct.then_some(self.left.path),
            right_path: distinct.then_some(self.right.path),
            identity: self.identity,
        }
    }
}

fn member<'a>(element: &'a Node<'a>, key: &str) -> Option<&'a Node<'a>> {
    match &element.value {
        Value::Object(fields) => fields.get(key),
        _ => None,
    }
}

struct Keys<'a> {
    positions: BTreeMap<(u8, &'a str), usize>,
    order: Vec<(u8, &'a str)>,
}
impl<'a> Keys<'a> {
    fn new(elements: &'a [Node<'a>], key: &str, side: &str, path: &str) -> Result<Self, String> {
        let mut positions = BTreeMap::new();
        let mut order = Vec::with_capacity(elements.len());
        for (i, element) in elements.iter().enumerate() {
            let field =
                member(element, key).ok_or_else(|| format!("{side} KEY_MISSING {path}/{i}"))?;
            let id = match &field.value {
                Value::Text(v) => (0, v.as_str()),
                Value::Number(v) => (1, v.as_str()),
                Value::Atom if field.raw != "null" => (2, field.raw),
                _ => return Err(format!("{side} KEY_INVALID {path}/{i}")),
            };
            if positions.insert(id, i).is_some() {
                return Err(format!("{side} KEY_DUPLICATE {path}/{i}"));
            }
            order.push(id);
        }
        Ok(Self { positions, order })
    }
}

// A longest increasing subsequence of paired indices is the largest set that
// can stay in place. Insertions and deletions never produce phantom moves.
fn anchors(left: &Keys<'_>, right: &Keys<'_>) -> Vec<(usize, usize)> {
    let mut tails: Vec<(usize, usize)> = vec![];
    let mut prev = vec![None; left.order.len()];
    for (i, id) in left.order.iter().enumerate() {
        let Some(&j) = right.positions.get(id) else {
            continue;
        };
        let k = tails.partition_point(|&(_, y)| y < j);
        if k > 0 {
            prev[i] = Some(tails[k - 1]);
        }
        if k == tails.len() {
            tails.push((i, j));
        } else {
            tails[k] = (i, j);
        }
    }
    let mut result = Vec::with_capacity(tails.len());
    let mut point = tails.last().copied();
    while let Some((i, j)) = point {
        result.push((i, j));
        point = prev[i];
    }
    result.reverse();
    result
}

/// Use the next stationary record, or the end of the common sequence, as the
/// insertion anchor. This also works when either side has unmatched records.
fn insert_before(stable: &[(usize, usize)], index: usize, other_len: usize) -> usize {
    let n = stable.partition_point(|&(x, _)| x < index);
    if n < stable.len() {
        stable[n].1
    } else {
        stable.last().map_or(other_len, |&(_, j)| j + 1)
    }
}

struct Walker<'k, F> {
    key: Option<&'k str>,
    emit: F,
    object_arrays: bool,
    matched: bool,
}
impl<'a, F: FnMut(Delta<'a>)> Walker<'_, F> {
    fn visit(
        &mut self,
        a: Location<'a>,
        b: Location<'a>,
        identity: Option<&str>,
    ) -> Result<(), String> {
        let kind = match (a.item, b.item) {
            (Some(l), Some(r)) => match (&l.value, &r.value) {
                (Value::Object(x), Value::Object(y)) => {
                    for name in x.keys().chain(y.keys()).collect::<BTreeSet<_>>() {
                        let token = name.replace('~', "~0").replace('/', "~1");
                        self.visit(
                            a.child(&token, x.get(name)),
                            b.child(&token, y.get(name)),
                            identity,
                        )?;
                    }
                    return Ok(());
                }
                (Value::List(x), Value::List(y)) => {
                    self.object_arrays |= x
                        .iter()
                        .chain(y)
                        .any(|node| matches!(node.value, Value::Object(_)));
                    if let Some(key) = self
                        .key
                        .filter(|k| x.iter().chain(y).any(|node| member(node, k).is_some()))
                    {
                        self.matched = true;
                        return self.keyed(&a, &b, x, y, key);
                    }
                    for i in 0..x.len().max(y.len()) {
                        self.visit(
                            a.element(x, (i < x.len()).then_some(i), i.min(x.len())),
                            b.element(y, (i < y.len()).then_some(i), i.min(y.len())),
                            identity,
                        )?;
                    }
                    return Ok(());
                }
                (Value::Text(x), Value::Text(y)) | (Value::Number(x), Value::Number(y))
                    if x == y =>
                {
                    return Ok(())
                }
                _ if l.raw == r.raw => return Ok(()),
                _ => "modified",
            },
            (Some(_), None) => "leftOnly",
            (None, Some(_)) => "rightOnly",
            (None, None) => return Ok(()),
        };
        (self.emit)(Delta {
            left: a,
            right: b,
            kind,
            identity: identity.map(str::to_owned),
        });
        Ok(())
    }

    fn keyed(
        &mut self,
        a: &Location<'a>,
        b: &Location<'a>,
        x: &'a [Node<'a>],
        y: &'a [Node<'a>],
        key: &str,
    ) -> Result<(), String> {
        let left = Keys::new(x, key, "L", &a.path)?;
        let right = Keys::new(y, key, "R", &b.path)?;
        let stable = anchors(&left, &right);
        let inverse: Vec<_> = stable.iter().map(|&(i, j)| (j, i)).collect();
        for (i, id) in left.order.iter().enumerate() {
            let j = right.positions.get(id).copied();
            let l = a.element(
                x,
                Some(i),
                j.map_or(i, |j| insert_before(&inverse, j, x.len())),
            );
            let r = b.element(y, j, insert_before(&stable, i, y.len()));
            let identifier = format!("{key}={}", member(&x[i], key).unwrap().raw);
            if j.is_some() && stable.binary_search_by_key(&i, |p| p.0).is_err() {
                (self.emit)(Delta {
                    left: l.clone(),
                    right: r.clone(),
                    kind: "moved",
                    identity: Some(identifier.clone()),
                });
            }
            self.visit(l, r, Some(&identifier))?;
        }
        for (j, id) in right.order.iter().enumerate() {
            if !left.positions.contains_key(id) {
                let l = a.element(x, None, insert_before(&inverse, j, x.len()));
                let r = b.element(y, Some(j), j);
                let identifier = format!("{key}={}", member(&y[j], key).unwrap().raw);
                self.visit(l, r, Some(&identifier))?;
            }
        }
        Ok(())
    }
}

fn walk(
    left: &str,
    right: &str,
    key: Option<&str>,
    emit: impl FnMut(Delta<'_>),
) -> Result<(), String> {
    let l = parse(left).map_err(|e| format!("L {e}"))?;
    let r = parse(right).map_err(|e| format!("R {e}"))?;
    let mut walker = Walker {
        key: key.filter(|k| !k.is_empty()),
        emit,
        object_arrays: false,
        matched: false,
    };
    walker.visit(Location::root(&l), Location::root(&r), None)?;
    if walker.key.is_some() && walker.object_arrays && !walker.matched {
        return Err("KEY_UNKNOWN".into());
    }
    Ok(())
}

pub fn compare(left: &str, right: &str) -> Result<Vec<Change>, String> {
    compare_keyed(left, right, None)
}
pub fn compare_keyed(
    left: &str,
    right: &str,
    array_key: Option<&str>,
) -> Result<Vec<Change>, String> {
    let mut out = vec![];
    walk(left, right, array_key, |delta| out.push(delta.describe()))?;
    Ok(out)
}

impl Node<'_> {
    fn end(&self) -> usize {
        self.start + self.raw.len()
    }
    fn children(&self) -> Result<Vec<&Node<'_>>, String> {
        match &self.value {
            Value::Object(fields) => {
                let mut entries: Vec<_> = fields.values().collect();
                entries.sort_unstable_by_key(|n| n.member);
                Ok(entries)
            }
            Value::List(items) => Ok(items.iter().collect()),
            _ => Err("JSON_CONTAINER".to_owned()),
        }
    }
}

fn splice(text: &str, start: usize, end: usize, replacement: &str) -> String {
    let mut out = String::with_capacity(text.len() - (end - start) + replacement.len());
    out.push_str(&text[..start]);
    out.push_str(replacement);
    out.push_str(&text[end..]);
    out
}

/// Move within the destination only. Carry the target's own record, including
/// unmerged fields, verbatim and leave the whitespace at every slot intact.
fn relocate(target: &str, entries: &[&Node<'_>], current: usize, slot: usize) -> String {
    let mut order = entries.to_vec();
    let moved = order.remove(current);
    order.insert(slot - usize::from(current < slot), moved);
    let mut out = String::with_capacity(target.len());
    let mut at = 0;
    for (destination, value) in entries.iter().zip(order) {
        out.push_str(&target[at..destination.start]);
        out.push_str(value.raw);
        at = destination.end();
    }
    out.push_str(&target[at..]);
    out
}

fn patch(
    source: &str,
    target: &str,
    from: &Location<'_>,
    to: &Location<'_>,
    moved: bool,
) -> Result<String, String> {
    if let (Some(src), Some(dest)) = (from.item, to.item) {
        if !moved {
            return Ok(splice(target, dest.start, dest.end(), src.raw));
        }
    }
    let parent = to.parent.ok_or("JSON_CONTAINER")?;
    let entries = parent.children()?;
    if let Some(dest) = to.item {
        let i = entries
            .iter()
            .position(|n| n.start == dest.start)
            .ok_or("JSON_CONTAINER")?;
        if moved {
            return Ok(relocate(
                target,
                &entries,
                i,
                to.slot.ok_or("JSON_CONTAINER")?,
            ));
        }
        let (start, end) = if let Some(next) = entries.get(i + 1) {
            (dest.member, next.member)
        } else if i > 0 {
            (entries[i - 1].end(), dest.end())
        } else {
            (dest.member, dest.end())
        };
        return Ok(splice(target, start, end, ""));
    }
    let src = from.item.ok_or("JSON_CONTAINER")?;
    let raw = &source[src.member..src.end()];
    let first = parent.start + 1;
    if entries.is_empty() {
        let interior = &target[first..parent.end() - 1];
        let prefix = if interior.contains(['\n', '\r']) {
            let line_end = if interior.contains("\r\n") {
                "\r\n"
            } else if interior.contains('\n') {
                "\n"
            } else {
                "\r"
            };
            let indent = interior.rsplit(['\r', '\n']).next().unwrap_or("");
            format!("{line_end}{indent}  ")
        } else {
            String::new()
        };
        return Ok(splice(target, first, first, &format!("{prefix}{raw}")));
    }
    // Preserve the target's exact comma spacing and line ending when possible.
    let sep = if entries.len() > 1 {
        target[entries[0].end()..entries[1].member].to_string()
    } else {
        format!(",{}", &target[first..entries[0].member])
    };
    let slot = to.slot.unwrap_or(entries.len());
    if slot < entries.len() {
        let pos = entries[slot].member;
        Ok(splice(target, pos, pos, &format!("{raw}{sep}")))
    } else {
        let pos = entries[entries.len() - 1].end();
        Ok(splice(target, pos, pos, &format!("{sep}{raw}")))
    }
}

/// Pure preview. No object reserialization, file path or disk writes.
pub fn preview_merge(
    left: &str,
    right: &str,
    array_key: Option<&str>,
    index: usize,
    to_right: bool,
) -> Result<String, String> {
    let mut n = 0;
    let mut result = None;
    walk(left, right, array_key, |delta| {
        if n == index {
            let moved = delta.kind == "moved";
            result = Some(if to_right {
                patch(left, right, &delta.left, &delta.right, moved)
            } else {
                patch(right, left, &delta.right, &delta.left, moved)
            });
        }
        n += 1;
    })?;
    let text = result.ok_or("JSON_CHANGE")??;
    parse(&text).map_err(|e| format!("JSON_RESULT {e}"))?;
    Ok(text)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn equivalent() {
        assert!(compare(
            r#"{"乙":1.3,"a":{"b":null,"x":"\u0020"}}"#,
            r#"{"a":{"x":" ","b":null},"乙":130e-2}"#
        )
        .unwrap()
        .is_empty());
        assert!(compare("-0", "0.000").unwrap().is_empty());
    }
    #[test]
    fn pointers() {
        let c = compare(
            r#"{"a/b~":[true,null,0],"old":null}"#,
            r#"{"a/b~":[true,2],"new":null}"#,
        )
        .unwrap();
        assert_eq!(
            c.iter().map(|x| x.path.as_str()).collect::<Vec<_>>(),
            ["/a~1b~0/1", "/a~1b~0/2", "/new", "/old"]
        );
        assert_eq!(c[2].left, None);
        assert_eq!(c[2].right.as_deref(), Some("null"));
    }
    #[test]
    fn precision_and_types() {
        for (l, r) in [
            ("9007199254740993", "9007199254740992"),
            ("1.000000000000000000001", "1"),
            ("1", r#""1""#),
            ("null", "false"),
            ("[]", "{}"),
        ] {
            let c = compare(l, r).unwrap();
            assert_eq!(c.len(), 1);
            assert_eq!(c[0].path, "");
            assert_eq!(c[0].left.as_deref(), Some(l));
        }
    }
    #[test]
    fn invalid() {
        for bad in [
            r#"{"a":1,"a":2}"#,
            "{}x",
            "[1,]",
            "{",
            "",
            "中文",
            "nulltrue",
            "01",
            r#""\x""#,
        ] {
            assert!(compare("{}", bad).unwrap_err().starts_with("R "));
        }
    }
}
