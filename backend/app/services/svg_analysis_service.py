
from pathlib import Path
import xml.etree.ElementTree as ET
from typing import Any


DRAWABLE_ELEMENTS = {
    "path",
    "circle",
    "ellipse",
    "rect",
    "line",
    "polygon",
    "polyline",
}

SVG_NAMESPACE = "{http://www.w3.org/2000/svg}"


def local_tag(tag: str) -> str:
    """Remove the XML namespace from an element tag."""
    return tag.split("}")[-1]


def count_drawables(element: ET.Element) -> dict[str, int]:
    """Count drawable elements inside an SVG element."""
    counts = {}

    for child in element.iter():
        tag = local_tag(child.tag)

        if tag in DRAWABLE_ELEMENTS:
            counts[tag] = counts.get(tag, 0) + 1

    return counts

def count_direct_drawables(element: ET.Element) -> dict[str, int]:
    """Count only drawable elements directly inside an SVG element."""
    counts = {}

    for child in element:
        tag = local_tag(child.tag)

        if tag in DRAWABLE_ELEMENTS:
            counts[tag] = counts.get(tag, 0) + 1

    return counts


def analyze_svg(svg_path: str | Path) -> dict[str, Any]:
    """
    Parse an SVG and extract its structural metadata.

    This function does not infer scientific meaning.
    """

    path = Path(svg_path)

    if not path.exists():
        raise FileNotFoundError(f"SVG file not found: {path}")

    if path.suffix.lower() != ".svg":
        raise ValueError("Expected an SVG file")

    tree = ET.parse(path)
    root = tree.getroot()

    if local_tag(root.tag) != "svg":
        raise ValueError("Root element is not SVG")

    view_box = root.get("viewBox")

    all_elements = list(root.iter())
    groups = [
        element for element in all_elements
        if local_tag(element.tag) == "g"
    ]

    element_to_id = {
        id(element): index + 1
        for index, element in enumerate(groups)
    }

    parent_map = {
        child: parent
        for parent in root.iter()
        for child in parent
    }

    group_data = []

    child_groups = {
        id(group): [
            element_to_id[id(child)]
            for child in group
            if local_tag(child.tag) == "g"
        ]
        for group in groups
    }

    for group in groups:
        group_number = element_to_id[id(group)]

        depth = 0
        ancestor = parent_map.get(group)

        while ancestor is not None:
            if local_tag(ancestor.tag) == "g":
                depth += 1

            ancestor = parent_map.get(ancestor)

        parent = None
        ancestor = parent_map.get(group)

        while ancestor is not None:
            if local_tag(ancestor.tag) == "g":
                parent = element_to_id.get(id(ancestor))
                break

            ancestor = parent_map.get(ancestor)

       

        group_data.append({
            "element_ref": f"group_{group_number}",
            "source_id": group.get("id"),
            "parent_ref": f"group_{parent}" if parent else None,

                        "depth": depth,
            "child_groups": [
                f"group_{child}"
                for child in child_groups[id(group)]
            ],
            "has_nested_groups": bool(child_groups[id(group)]),
            "transform": group.get("transform"),
            "direct_children": len(group),
            "direct_drawable_counts": count_direct_drawables(group),
            "descendant_drawable_counts": count_drawables(group),
        })

    total_counts = count_drawables(root)

    return {
        "file_name": path.name,
        "view_box": view_box,
        "width": root.get("width"),
        "height": root.get("height"),
        "total_elements": len(all_elements),
        "total_groups": len(groups),
        "total_drawables": total_counts,
        "groups": group_data,
    }
