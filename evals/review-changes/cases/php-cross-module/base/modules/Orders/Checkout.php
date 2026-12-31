<?php

declare(strict_types=1);

namespace Acme\Orders;

final class Checkout
{
    public function __construct(private readonly EventBus $events)
    {
    }

    public function complete(int $orderId, int $customerId, int $totalCents): void
    {
        $event = new OrderPlaced($orderId, $customerId, $totalCents);

        $this->events->publish(OrderPlaced::NAME, $event->payload());
    }
}
