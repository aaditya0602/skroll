# Problem set: worked problems

## Problem 1: probes in a sorted list

Search for 44 in the sorted list 3, 8, 12, 17, 23, 31, 44, 58.

Solution: with positions 0 to 7, binary search probes positions 3, 5 and 6, finding 44 on the third probe. Linear search needs 7 comparisons.

## Problem 2: hashing by remainder

Insert 10, 22, 31, 4, 15, 28 into a table with 7 slots using h(k) = k mod 7.

Solution: the home slots are 3, 1, 3, 4, 1 and 0. With linear probing the keys end up in slots 3, 1, 4, 5, 2 and 0.

## Problem 3: two losses

Delivery times were 2, 3, 4 and 11 minutes, and a model predicts a single number c.

Solution: mean squared loss is smallest at c = 5, the mean. Mean absolute loss is smallest for any c from 3 to 4, which includes the median 3.5.

## Problem 4: three steps downhill

Minimise L(w) = (w - 3)^2 from w = 0 with learning rate 0.25.

Solution: the gradient is 2(w - 3). The steps give w = 1.5, then 2.25, then 2.625, and the distance to 3 halves every time.
