# Lecture 1: Searching a list

## Linear search

Linear search checks the items one at a time, from the start, until it finds the target or runs out of items.

In the worst case linear search makes n comparisons on a list of n items.

It asks nothing of the data: the list may be in any order.

## Binary search

Binary search looks at the middle item of the remaining range and throws away the half that cannot contain the target.

Each probe cuts the remaining range at least in half, so the worst case is floor(log2 n) + 1 probes.

For a list of 1,000,000 sorted items that is 20 probes, against 1,000,000 comparisons for linear search.

## The invariant

The invariant is this: if the target is in the list at all, it lies between positions lo and hi.

Sorted order is what lets one comparison rule out a whole half: if the middle item is smaller than the target, everything to its left is smaller too.

On unsorted data binary search can report that an item is missing when it is in the list.

The loop stops when lo passes hi, which means the range is empty and the target is not present.

```python
def find(a, x):
    lo, hi = 0, len(a) - 1
    while lo <= hi:
        mid = (lo + hi) // 2
        if a[mid] == x:
            return mid
        if a[mid] < x:
            lo = mid + 1
        else:
            hi = mid - 1
    return -1
```

## When sorting pays

Sorting costs extra work up front, so binary search pays off when you search the same data many times.
