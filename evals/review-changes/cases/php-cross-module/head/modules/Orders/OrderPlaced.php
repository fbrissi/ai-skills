<?php

declare(strict_types=1);

namespace Acme\Orders;

final readonly class OrderPlaced
{
    public const NAME = 'orders.placed';

    public function __construct(
        public int $orderId,
        public int $buyerId,
        public int $totalCents,
    ) {
    }

    /** @return array<string, int> */
    public function payload(): array
    {
        return [
            'order_id' => $this->orderId,
            'buyer_id' => $this->buyerId,
            'total_cents' => $this->totalCents,
        ];
    }
}
